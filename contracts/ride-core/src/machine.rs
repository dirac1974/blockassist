use crate::{clocks, Split, MAX_REDRAWS};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Searching,
    OnTheWay,
    Arrived,
    InTrip,
    Ended,
    Agreeing,
    Panel,
    /// App only. The chain has no such state: a fare held without a deadline would be a lock.
    SafetyHold,
    Settled,
    Cancelled,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Actor {
    Rider,
    Driver,
    /// Anyone may report that a deadline has passed.
    Clock,
    Panel,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EndedBy {
    Person,
    Timeout,
}

/// Which clock runs while no driver has accepted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Booking {
    /// The app is still looking for a driver (`offerTimeout`).
    OpenOffer,
    /// On-chain: one driver is already named (`acceptTimeout`).
    NamedDriver,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PanelFailure {
    /// Fewer than the quorum named a refund. Only final once no redraw is left.
    NoQuorum,
    PoolTooSmall,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Event {
    DriverAccepts,
    DriverArrives,
    Start,
    End,
    Cancel,
    AllGood,
    /// `asked`: what the reporter wants the rider to get back, in cents. A report that asks for
    /// nothing is a note between the two people: it is refused here and changes no clock.
    Report { asked: u64 },
    /// `refund`: what the rider gets back, in cents.
    Offer { refund: u64 },
    /// Names the refund being accepted, so an offer changed in the meantime is not accepted.
    AcceptOffer { refund: u64 },
    /// The signer gives the other side everything.
    Concede,
    AskPanel,
    Verdict { refund_bps: u16 },
    Redraw,
    PanelFails(PanelFailure),
    SafetyReport,
    Timeout,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The event does not exist in this state.
    NotAllowedNow,
    /// The event exists in this state, but not for this actor.
    WrongActor,
    TooEarly,
    /// The state's deadline has passed; only `Timeout` applies.
    TooLate,
    /// A refund above the fare, or a report that asks for nothing.
    InvalidRefund,
    /// The other side's latest offer is a different amount.
    OfferChanged,
}

/// Facts about one ride. Times are unix seconds and only meaningful once their state was reached.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ride {
    pub state: State,
    /// In cents.
    pub fare: u64,
    pub booking: Booking,
    pub booked_at: i64,
    pub accepted_at: i64,
    pub arrived_at: i64,
    /// `None`: the trip never started.
    pub started_at: Option<i64>,
    pub ended_at: i64,
    pub ended_by: EndedBy,
    pub reported_at: i64,
    /// Standing offers (refund to the rider, in cents); a new offer replaces the same side's older one.
    pub rider_offer: Option<u64>,
    pub driver_offer: Option<u64>,
    /// The highest refund the driver ever offered. Never decreases.
    pub highest_driver_offer: Option<u64>,
    pub redraws: u8,
}

/// The ride after an event, and how the fare is divided if the event ended the ride.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Step {
    pub ride: Ride,
    pub split: Option<Split>,
}

impl Ride {
    pub fn booked(booking: Booking, fare: u64, now: i64) -> Self {
        Ride {
            state: State::Searching,
            fare,
            booking,
            booked_at: now,
            accepted_at: 0,
            arrived_at: 0,
            started_at: None,
            ended_at: 0,
            ended_by: EndedBy::Person,
            reported_at: 0,
            rider_offer: None,
            driver_offer: None,
            highest_driver_offer: None,
            redraws: 0,
        }
    }

    /// When the clock moves this ride on. `None` only for settled, cancelled and `SafetyHold`.
    pub fn deadline(&self) -> Option<i64> {
        let (from, wait) = match self.state {
            State::Searching => (
                self.booked_at,
                match self.booking {
                    Booking::OpenOffer => clocks::OFFER_TIMEOUT,
                    Booking::NamedDriver => clocks::ACCEPT_TIMEOUT,
                },
            ),
            State::OnTheWay => (self.accepted_at, clocks::NO_PROGRESS_TIMEOUT),
            State::Arrived => (self.arrived_at, clocks::NO_PROGRESS_TIMEOUT),
            State::InTrip => (self.started_at.unwrap_or(self.arrived_at), clocks::TRIP_TIMEOUT),
            State::Ended => (
                self.ended_at,
                match self.ended_by {
                    EndedBy::Person => clocks::PAYOUT_AFTER_ENDED_BY_PERSON,
                    EndedBy::Timeout => clocks::PAYOUT_AFTER_ENDED_BY_TIMEOUT,
                },
            ),
            State::Agreeing => (self.reported_at, clocks::AGREE_WINDOW),
            State::Panel => (self.reported_at, clocks::DISPUTE_DEADLINE),
            State::SafetyHold | State::Settled | State::Cancelled => return None,
        };
        Some(from.saturating_add(wait))
    }

    pub fn timed_out(&self, now: i64) -> bool {
        self.deadline().is_some_and(|at| now >= at)
    }

    pub fn apply(&self, event: Event, by: Actor, now: i64) -> Result<Step, Error> {
        self.authorize(event, by)?;
        if event == Event::Timeout {
            return match self.deadline() {
                Some(deadline) if now >= deadline => Ok(self.time_out(deadline)),
                _ => Err(Error::TooEarly),
            };
        }
        // Reporting danger is never too late while the fare is still held.
        if self.timed_out(now) && event != Event::SafetyReport {
            return Err(Error::TooLate);
        }

        let mut ride = *self;
        let mut split = None;
        ride.state = match event {
            Event::DriverAccepts => {
                ride.accepted_at = now;
                State::OnTheWay
            }
            Event::DriverArrives => {
                ride.arrived_at = now;
                State::Arrived
            }
            Event::Start => {
                ride.started_at = Some(now);
                State::InTrip
            }
            Event::End => {
                ride.ended_at = now;
                ride.ended_by = EndedBy::Person;
                State::Ended
            }
            Event::Cancel => {
                let may_leave_at = self.arrived_at.saturating_add(clocks::DRIVER_MAY_LEAVE_AFTER);
                if self.state == State::Arrived && by == Actor::Driver && now < may_leave_at {
                    return Err(Error::TooEarly);
                }
                split = Some(self.full_refund());
                State::Cancelled
            }
            Event::AllGood => {
                split = Some(self.full_fare());
                State::Settled
            }
            Event::Report { asked } => {
                if asked == 0 || asked > self.fare {
                    return Err(Error::InvalidRefund);
                }
                ride.reported_at = now;
                State::Agreeing
            }
            Event::Offer { refund } => {
                if refund > self.fare {
                    return Err(Error::InvalidRefund);
                }
                if by == Actor::Driver {
                    ride.driver_offer = Some(refund);
                    ride.highest_driver_offer = ride.highest_driver_offer.max(Some(refund));
                } else {
                    ride.rider_offer = Some(refund);
                }
                State::Agreeing
            }
            Event::AcceptOffer { refund } => {
                let standing = if by == Actor::Driver { self.rider_offer } else { self.driver_offer };
                if standing.ok_or(Error::NotAllowedNow)? != refund {
                    return Err(Error::OfferChanged);
                }
                split = Some(Split::by_amount(self.fare, refund).ok_or(Error::InvalidRefund)?);
                State::Settled
            }
            Event::Concede => {
                split = Some(if by == Actor::Driver { self.full_refund() } else { self.full_fare() });
                State::Settled
            }
            Event::AskPanel => State::Panel,
            Event::Verdict { refund_bps } => {
                split = Some(Split::by_share(self.fare, refund_bps).ok_or(Error::InvalidRefund)?);
                State::Settled
            }
            Event::Redraw => {
                if self.redraws >= MAX_REDRAWS {
                    return Err(Error::NotAllowedNow);
                }
                ride.redraws += 1;
                State::Panel
            }
            Event::PanelFails(why) => {
                if why == PanelFailure::NoQuorum && self.redraws < MAX_REDRAWS {
                    return Err(Error::NotAllowedNow);
                }
                split = Some(self.fallback());
                State::Settled
            }
            Event::SafetyReport => State::SafetyHold,
            Event::Timeout => return Err(Error::NotAllowedNow),
        };
        Ok(Step { ride, split })
    }

    fn full_refund(&self) -> Split {
        Split { rider: self.fare, driver: 0 }
    }

    fn full_fare(&self) -> Split {
        Split { rider: 0, driver: self.fare }
    }

    fn fallback(&self) -> Split {
        Split::fallback(self.fare, self.started_at.is_some(), self.highest_driver_offer)
    }

    fn time_out(&self, deadline: i64) -> Step {
        let mut ride = *self;
        let mut split = None;
        ride.state = match self.state {
            State::Searching | State::OnTheWay | State::Arrived => {
                // The "never started" half of the fallback: everything back.
                split = Some(self.fallback());
                State::Cancelled
            }
            State::InTrip => {
                // Not when it is reported: a late report must not hold the driver's money longer.
                ride.ended_at = deadline;
                ride.ended_by = EndedBy::Timeout;
                State::Ended
            }
            State::Ended => {
                split = Some(self.full_fare());
                State::Settled
            }
            State::Agreeing => State::Panel,
            State::Panel => {
                split = Some(self.fallback());
                State::Settled
            }
            same @ (State::SafetyHold | State::Settled | State::Cancelled) => same,
        };
        Step { ride, split }
    }

    /// The `from`, `event` and `by` columns of the table.
    fn authorize(&self, event: Event, by: Actor) -> Result<(), Error> {
        use Actor::{Clock, Driver, Panel, Rider};
        let allowed: &[Actor] = match (self.state, event) {
            (State::Searching, Event::DriverAccepts) => &[Driver],
            (State::Searching, Event::Cancel) => &[Rider],
            (State::OnTheWay, Event::DriverArrives) => &[Driver],
            (State::OnTheWay | State::Arrived, Event::Cancel) => &[Rider, Driver],
            (State::Arrived, Event::Start) => &[Rider],
            (State::InTrip, Event::End) => &[Rider, Driver],
            (State::Ended, Event::AllGood) => &[Rider],
            (State::Ended, Event::Report { .. }) => &[Rider, Driver],
            (State::Agreeing, Event::Offer { .. } | Event::AcceptOffer { .. } | Event::AskPanel) => &[Rider, Driver],
            (State::Agreeing | State::Panel, Event::Concede) => &[Rider, Driver],
            (State::Panel, Event::Verdict { .. }) => &[Panel],
            (State::Panel, Event::Redraw | Event::PanelFails(_)) => &[Clock],
            (
                State::OnTheWay | State::Arrived | State::InTrip | State::Ended | State::Agreeing | State::Panel,
                Event::SafetyReport,
            ) => &[Rider, Driver],
            (State::SafetyHold | State::Settled | State::Cancelled, _) => return Err(Error::NotAllowedNow),
            (_, Event::Timeout) => &[Clock],
            _ => return Err(Error::NotAllowedNow),
        };
        if allowed.contains(&by) {
            Ok(())
        } else {
            Err(Error::WrongActor)
        }
    }
}
