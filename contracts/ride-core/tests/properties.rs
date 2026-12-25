//! Exhaustive walks and guard tests, independent of the table's text.

use ride_core::*;
use std::collections::HashSet;

const T0: i64 = 1_800_000_000;
const FARE: u64 = 1_600;

fn at(state: State) -> Ride {
    Ride {
        state,
        accepted_at: T0,
        arrived_at: T0,
        started_at: Some(T0),
        ended_at: T0,
        reported_at: T0,
        ..Ride::booked(Booking::NamedDriver, FARE, T0)
    }
}

fn refund(step: Result<Step, Error>) -> Result<Option<u64>, Error> {
    step.map(|s| s.split.map(|split| split.rider))
}

#[test]
fn shares_conserve_money_and_round_up_for_the_rider() {
    for fare in (0..=MAX_FARE_CENTS).step_by(37).chain([1, 2, 3, 701, 1_420, 24_999, 25_000, u64::MAX]) {
        let mut last = 0;
        for bps in (0..=BPS).step_by(125).chain([10_000]) {
            let s = Split::by_share(fare, bps).unwrap();
            assert_eq!(s.rider.checked_add(s.driver), Some(fare));
            assert_eq!(u128::from(s.rider), (u128::from(fare) * u128::from(bps) + 9_999) / 10_000);
            assert!(s.rider >= last, "a higher share never gives less");
            last = s.rider;
        }
        assert_eq!(last, fare);
    }
    assert_eq!(Split::by_share(1_000, 10_001), None);
    assert_eq!(Split::by_amount(1_000, 1_001), None);
}

#[test]
fn fares() {
    assert!([700, 1_420, 25_000].into_iter().all(valid_fare));
    assert!(![0, 699, 25_001, u64::MAX].into_iter().any(valid_fare));
}

#[test]
fn median_of_every_ballot() {
    let options: Vec<Option<u16>> = CHOICES_BPS.iter().copied().map(Some).chain([None]).collect();
    let mut ballots = 0;
    for code in 0..6usize.pow(5) {
        let votes: Vec<Option<u16>> = (0..5).map(|i| options[code / 6usize.pow(i) % 6]).collect();
        let mut named: Vec<u16> = votes.iter().flatten().copied().collect();
        named.sort_unstable();
        let expected = match named.len() {
            5 => Some(named[2]),
            4 => Some((named[1] + named[2]) / 2),
            3 => Some(named[1]),
            _ => None,
        };
        assert_eq!(median(&votes), expected, "{votes:?}");
        // One or two dishonest votes of five cannot leave the range of the other three.
        if let Some(m) = expected {
            assert!(named[0] <= m && m <= named[named.len() - 1]);
        }
        ballots += 1;
    }
    assert_eq!(ballots, 7_776);
    assert_eq!(median(&[Some(0); 6]), None, "more votes than seats");
}

#[test]
fn panel_result_redraws_once() {
    let short = [Some(0), Some(0), None, None, None];
    assert_eq!(panel_result(&short, 0), PanelResult::Redraw);
    assert_eq!(panel_result(&short, 1), PanelResult::Fails);
    let full = [Some(0), Some(2_500), Some(5_000), Some(10_000), None];
    assert_eq!(panel_result(&full, 0), PanelResult::Verdict(3_750));
}

#[test]
fn the_driver_must_wait_ten_minutes_before_leaving() {
    let ride = at(State::Arrived);
    let t = T0 + clocks::DRIVER_MAY_LEAVE_AFTER;
    assert_eq!(ride.apply(Event::Cancel, Actor::Driver, t - 1), Err(Error::TooEarly));
    assert_eq!(refund(ride.apply(Event::Cancel, Actor::Driver, t)), Ok(Some(FARE)));
    assert_eq!(refund(ride.apply(Event::Cancel, Actor::Rider, T0)), Ok(Some(FARE)));
}

#[test]
fn offers_are_accepted_by_the_other_side_only_and_only_as_shown() {
    let ride = at(State::Agreeing);
    let offer = |ride: &Ride, by, cents| ride.apply(Event::Offer { refund: cents }, by, T0).unwrap().ride;
    let accept = |ride: &Ride, by, cents| refund(ride.apply(Event::AcceptOffer { refund: cents }, by, T0));

    assert_eq!(accept(&ride, Actor::Rider, 0), Err(Error::NotAllowedNow), "no offer yet");
    let ride = offer(&ride, Actor::Driver, 600);
    assert_eq!(accept(&ride, Actor::Driver, 600), Err(Error::NotAllowedNow), "own offer");
    let lowered = offer(&ride, Actor::Driver, 100);
    assert_eq!(accept(&lowered, Actor::Rider, 600), Err(Error::OfferChanged), "swapped under the rider");
    assert_eq!(accept(&lowered, Actor::Rider, 100), Ok(Some(100)));
    let both = offer(&lowered, Actor::Rider, 900);
    assert_eq!(accept(&both, Actor::Driver, 900), Ok(Some(900)));
    assert_eq!(ride.apply(Event::Offer { refund: FARE + 1 }, Actor::Rider, T0), Err(Error::InvalidRefund));

    // The fallback keeps the highest offer, not the last one, and ignores the rider's.
    let panel = both.apply(Event::AskPanel, Actor::Rider, T0).unwrap().ride;
    let end = T0 + clocks::DISPUTE_DEADLINE;
    assert_eq!(refund(panel.apply(Event::Timeout, Actor::Clock, end)), Ok(Some(600)));
}

#[test]
fn fallback() {
    let rider = |started, offer| Split::fallback(FARE, started, offer).rider;
    assert_eq!(rider(true, None), 0);
    assert_eq!(rider(true, Some(400)), 400);
    assert_eq!(rider(false, None), FARE);
    assert_eq!(rider(false, Some(0)), FARE);

    // Never started: reached when a ride that was booked, accepted or waiting runs out of time.
    for state in [State::Searching, State::OnTheWay, State::Arrived] {
        let ride = Ride { started_at: None, ..at(state) };
        let end = ride.deadline().unwrap();
        assert_eq!(refund(ride.apply(Event::Timeout, Actor::Clock, end)), Ok(Some(FARE)), "{state:?}");
    }
}

#[test]
fn verdict_and_panel_guards() {
    let panel = at(State::Panel);
    let end = T0 + clocks::DISPUTE_DEADLINE;
    let verdict = |bps, now| refund(panel.apply(Event::Verdict { refund_bps: bps }, Actor::Panel, now));
    assert_eq!(verdict(7_500, end - 1), Ok(Some(1_200)));
    assert_eq!(verdict(7_500, end), Err(Error::TooLate));
    assert_eq!(verdict(10_001, T0), Err(Error::InvalidRefund));

    let fails = Event::PanelFails(PanelFailure::NoQuorum);
    assert_eq!(panel.apply(fails, Actor::Clock, T0), Err(Error::NotAllowedNow), "a redraw is left");
    let redrawn = panel.apply(Event::Redraw, Actor::Clock, T0).unwrap().ride;
    assert_eq!(redrawn.apply(Event::Redraw, Actor::Clock, T0), Err(Error::NotAllowedNow));
    assert_eq!(refund(redrawn.apply(fails, Actor::Clock, T0)), Ok(Some(0)));
}

#[test]
fn a_trip_nobody_ended_ends_at_its_deadline_however_late_that_is_reported() {
    let ride = at(State::InTrip);
    let ended_at = T0 + clocks::TRIP_TIMEOUT;
    for late in [0, 1, 500_000] {
        assert_eq!(ride.apply(Event::End, Actor::Driver, ended_at + late), Err(Error::TooLate));
        let ended = ride.apply(Event::Timeout, Actor::Clock, ended_at + late).unwrap().ride;
        assert_eq!((ended.ended_at, ended.ended_by), (ended_at, EndedBy::Timeout));
        assert_eq!(ended.deadline(), Some(ended_at + clocks::PAYOUT_AFTER_ENDED_BY_TIMEOUT));
    }
}

/// Every step happens at a time that no other step has, so a time taken from the wrong step, or
/// stored in the wrong field, cannot go unnoticed.
#[test]
fn every_step_stores_its_own_time_and_its_deadline_counts_from_it() {
    let mut now = T0;
    let mut expected = Ride::booked(Booking::NamedDriver, FARE, T0);
    assert_eq!(expected.deadline(), Some(T0 + clocks::ACCEPT_TIMEOUT));
    let mut ride = expected;
    let mut step = |event, by, wait, change: &dyn Fn(&mut Ride, i64), clock: i64| {
        now += wait;
        ride = ride.apply(event, by, now).unwrap_or_else(|e| panic!("{event:?}: {e:?}")).ride;
        change(&mut expected, now);
        assert_eq!(ride, expected, "{event:?}");
        assert_eq!(ride.deadline(), Some(now + clock), "{event:?}");
    };
    let (rider, driver) = (Actor::Rider, Actor::Driver);
    step(Event::DriverAccepts, driver, 11, &|r, t| (r.state, r.accepted_at) = (State::OnTheWay, t), clocks::NO_PROGRESS_TIMEOUT);
    step(Event::DriverArrives, driver, 23, &|r, t| (r.state, r.arrived_at) = (State::Arrived, t), clocks::NO_PROGRESS_TIMEOUT);
    step(Event::Start, rider, 47, &|r, t| (r.state, r.started_at) = (State::InTrip, Some(t)), clocks::TRIP_TIMEOUT);
    step(Event::End, driver, 95, &|r, t| (r.state, r.ended_at) = (State::Ended, t), clocks::PAYOUT_AFTER_ENDED_BY_PERSON);
    step(Event::Report { asked: FARE }, rider, 191, &|r, t| (r.state, r.reported_at) = (State::Agreeing, t), clocks::AGREE_WINDOW);
    // The panel's deadline counts from the report, not from the request.
    step(Event::AskPanel, driver, 383, &|r, _| r.state = State::Panel, clocks::DISPUTE_DEADLINE - 383);
}

#[test]
fn a_report_must_ask_for_something() {
    let ended = at(State::Ended);
    let report = |asked, by| ended.apply(Event::Report { asked }, by, T0).map(|step| step.ride.state);
    for by in [Actor::Rider, Actor::Driver] {
        assert_eq!(report(0, by), Err(Error::InvalidRefund));
        assert_eq!(report(1, by), Ok(State::Agreeing));
        assert_eq!(report(FARE, by), Ok(State::Agreeing));
        assert_eq!(report(FARE + 1, by), Err(Error::InvalidRefund));
    }
}

#[test]
fn conceding_gives_the_other_side_everything_whatever_was_offered() {
    for state in [State::Agreeing, State::Panel] {
        let ride = Ride { rider_offer: Some(900), driver_offer: Some(100), highest_driver_offer: Some(600), ..at(state) };
        let last = ride.deadline().unwrap() - 1;
        for now in [T0, last] {
            assert_eq!(refund(ride.apply(Event::Concede, Actor::Rider, now)), Ok(Some(0)));
            assert_eq!(refund(ride.apply(Event::Concede, Actor::Driver, now)), Ok(Some(FARE)));
        }
        assert_eq!(ride.apply(Event::Concede, Actor::Rider, last + 1), Err(Error::TooLate));
        for by in [Actor::Clock, Actor::Panel] {
            assert_eq!(ride.apply(Event::Concede, by, T0), Err(Error::WrongActor));
        }
    }
}

#[test]
fn the_driver_is_paid_72_hours_after_the_end_whoever_ended_it() {
    const HOUR: i64 = 3_600;
    let trip = at(State::InTrip);
    let ended = trip.apply(Event::End, Actor::Driver, T0 + HOUR).unwrap().ride;
    let nobody = trip.apply(Event::Timeout, Actor::Clock, T0 + 12 * HOUR).unwrap().ride;
    for (ride, ended_at) in [(ended, T0 + HOUR), (nobody, T0 + 12 * HOUR)] {
        let paid_at = ended_at + 72 * HOUR;
        assert_eq!(ride.apply(Event::Timeout, Actor::Clock, paid_at - 1), Err(Error::TooEarly));
        for event in [Event::Report { asked: FARE }, Event::AllGood] {
            assert!(ride.apply(event, Actor::Rider, paid_at - 1).is_ok());
            assert_eq!(ride.apply(event, Actor::Rider, paid_at), Err(Error::TooLate));
        }
        assert_eq!(refund(ride.apply(Event::Timeout, Actor::Clock, paid_at)), Ok(Some(0)));
    }
}

const EVENTS: [Event; 18] = [
    Event::DriverAccepts,
    Event::DriverArrives,
    Event::Start,
    Event::End,
    Event::Cancel,
    Event::AllGood,
    Event::Report { asked: 800 },
    Event::Offer { refund: 0 },
    Event::Offer { refund: 800 },
    Event::AcceptOffer { refund: 0 },
    Event::AcceptOffer { refund: 800 },
    Event::Concede,
    Event::AskPanel,
    Event::Verdict { refund_bps: 3_750 },
    Event::Redraw,
    Event::PanelFails(PanelFailure::NoQuorum),
    Event::PanelFails(PanelFailure::PoolTooSmall),
    Event::Timeout,
];

/// Walks every path, with each event at the first and last
/// second it could happen. Every ride settles exactly once, and no state is a dead end.
#[test]
fn every_path_settles_exactly_once_and_no_state_is_a_dead_end() {
    let start = Ride::booked(Booking::NamedDriver, FARE, T0);
    let mut todo = vec![(start, T0)];
    let mut seen: HashSet<String> = HashSet::new();
    let mut settled = 0;
    while let Some((ride, now)) = todo.pop() {
        if !seen.insert(format!("{ride:?}@{now}")) {
            continue;
        }
        let deadline = ride.deadline();
        if matches!(ride.state, State::Settled | State::Cancelled) {
            assert_eq!(deadline, None);
            settled += 1;
            for event in EVENTS {
                for by in [Actor::Rider, Actor::Driver, Actor::Clock, Actor::Panel] {
                    assert_eq!(ride.apply(event, by, now), Err(Error::NotAllowedNow));
                }
            }
            continue;
        }
        let deadline = deadline.unwrap_or_else(|| panic!("{ride:?} has no way out"));
        assert!(ride.apply(Event::Timeout, Actor::Clock, deadline.max(now)).is_ok());
        for t in [now, deadline - 1, deadline] {
            if t < now {
                continue;
            }
            for event in EVENTS {
                for by in [Actor::Rider, Actor::Driver, Actor::Clock, Actor::Panel] {
                    let Ok(step) = ride.apply(event, by, t) else { continue };
                    let ends = matches!(step.ride.state, State::Settled | State::Cancelled);
                    assert_eq!(step.split.is_some(), ends, "{ride:?} {event:?}");
                    if let Some(split) = step.split {
                        assert_eq!(split.rider + split.driver, FARE);
                        // Before the start the rider always gets everything back.
                        assert!(step.ride.started_at.is_some() || split.rider == FARE);
                    }
                    assert_eq!(event == Event::Timeout, t >= deadline, "{ride:?} {event:?} at {t}");
                    todo.push((step.ride, t));
                }
            }
        }
    }
    assert!(settled > 100, "only {settled} settled rides reached");
}
