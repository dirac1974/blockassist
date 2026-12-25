//! `core/rules/vectors.json`: cases worked out by hand from the table and shared with `core/`.

use ride_core::*;
use serde_json::Value;

fn vectors() -> Value {
    serde_json::from_str(include_str!("../../../core/rules/vectors.json")).unwrap()
}

fn rows<'a>(v: &'a Value, path: &str) -> &'a Vec<Value> {
    let rows = v.pointer(path).and_then(Value::as_array).unwrap_or_else(|| panic!("{path}"));
    assert!(!rows.is_empty(), "{path}");
    rows
}

fn cents(v: &Value) -> u64 {
    v.as_u64().unwrap_or_else(|| panic!("not an amount: {v}"))
}

fn bps(v: &Value) -> Option<u16> {
    v.as_u64().map(|n| u16::try_from(n).unwrap())
}

fn state(name: &Value) -> State {
    match name.as_str().unwrap() {
        "searching" => State::Searching,
        "on_the_way" => State::OnTheWay,
        "arrived" => State::Arrived,
        "in_trip" => State::InTrip,
        "ended" => State::Ended,
        "agreeing" => State::Agreeing,
        "panel" => State::Panel,
        "settled" => State::Settled,
        "cancelled" => State::Cancelled,
        other => panic!("unknown state {other}"),
    }
}

/// A ride that entered `state` at `at`.
fn entered(state: State, at: i64) -> Ride {
    let started = !matches!(state, State::Searching | State::OnTheWay | State::Arrived);
    Ride {
        state,
        accepted_at: at,
        arrived_at: at,
        started_at: started.then_some(at),
        ended_at: at,
        reported_at: at,
        ..Ride::booked(Booking::OpenOffer, 1_420, at)
    }
}

#[test]
fn version() {
    assert_eq!(vectors()["rules_version"], RULES_VERSION);
}

#[test]
fn refunds() {
    for row in rows(&vectors(), "/refunds") {
        let split = Split::by_share(cents(&row["fare_cents"]), bps(&row["refund_bps"]).unwrap()).unwrap();
        assert_eq!((split.rider, split.driver), (cents(&row["refund_cents"]), cents(&row["driver_cents"])), "{row}");
    }
}

#[test]
fn medians() {
    for row in rows(&vectors(), "/medians") {
        let mut votes: Vec<Option<u16>> = row["votes_bps"].as_array().unwrap().iter().map(bps).collect();
        votes.extend(vec![None; cents(&row["cannot_tell"]) as usize]);
        assert_eq!(median(&votes), bps(&row["result_bps"]), "{row}");
    }
}

#[test]
fn fallbacks() {
    for row in rows(&vectors(), "/fallbacks") {
        let fare = cents(&row["fare_cents"]);
        let mut ride = Ride { fare, ..entered(State::Agreeing, 0) };
        for (key, by) in [("driver_offers_cents", Actor::Driver), ("rider_offers_cents", Actor::Rider)] {
            for offer in row[key].as_array().unwrap() {
                ride = ride.apply(Event::Offer { refund: cents(offer) }, by, 0).unwrap().ride;
            }
        }
        ride = ride.apply(Event::AskPanel, Actor::Rider, 0).unwrap().ride;
        if row["trip_started"] == false {
            ride.started_at = None;
        }
        let split = ride.apply(Event::Timeout, Actor::Clock, clocks::DISPUTE_DEADLINE).unwrap().split.unwrap();
        assert_eq!((split.rider, split.driver), (cents(&row["refund_cents"]), cents(&row["driver_cents"])), "{row}");
    }
}

#[test]
fn clocks_run_out_exactly_on_time() {
    for row in rows(&vectors(), "/clocks") {
        let at = row["entered_at"].as_i64().unwrap();
        let deadline = row["deadline_at"].as_i64().unwrap();
        let mut ride = entered(state(&row["from"]), at);
        if row["ended_by"] == "timeout" {
            ride.ended_by = EndedBy::Timeout;
        }
        let step = if row["panel_phase"].is_null() {
            assert_eq!(ride.apply(Event::Timeout, Actor::Clock, deadline - 1), Err(Error::TooEarly), "{row}");
            ride.apply(Event::Timeout, Actor::Clock, deadline)
        } else {
            // The phases of a panel are timed by whoever runs it; the ride learns the outcome.
            let length = if row["panel_phase"] == "seating" { clocks::PANEL_SEATING } else { clocks::PANEL_VOTING };
            assert_eq!(at + length, deadline, "{row}");
            ride.redraws = cents(&row["panel_round"]) as u8;
            let event = match panel_result(&[], ride.redraws) {
                PanelResult::Redraw => Event::Redraw,
                PanelResult::Fails => Event::PanelFails(PanelFailure::NoQuorum),
                PanelResult::Verdict(_) => panic!("a verdict without votes"),
            };
            ride.apply(event, Actor::Clock, deadline)
        };
        let step = step.unwrap_or_else(|e| panic!("{row}: {e:?}"));
        assert_eq!(step.ride.state, state(&row["to"]), "{row}");
        let expected = bps(&row["refund_bps"]).map(|b| Split::by_share(ride.fare, b).unwrap());
        assert_eq!(step.split, expected, "{row}");
    }
}

#[test]
fn a_trip_nobody_ended() {
    let v = vectors();
    for row in rows(&v, "/trip_nobody_ended") {
        let now = row["at"].as_i64().unwrap();
        let mut ride = entered(State::InTrip, row["trip_started_at"].as_i64().unwrap());
        // Nobody touched the ride before `now`; the clock catches up first.
        let (mut settled_at, mut split) = (None, None);
        while let Some(deadline) = ride.deadline().filter(|at| *at <= now) {
            let step = ride.apply(Event::Timeout, Actor::Clock, now).unwrap();
            (ride, split) = (step.ride, step.split);
            settled_at = split.map(|_| deadline);
        }
        let event = match row["event"].as_str().unwrap() {
            "end" => Event::End,
            "report" => Event::Report { asked: 100 },
            "all_good" => Event::AllGood,
            other => panic!("unknown event {other}"),
        };
        let by = if row["by"] == "rider" { Actor::Rider } else { Actor::Driver };
        match ride.apply(event, by, now) {
            Ok(step) => {
                assert!(row["error"].is_null(), "{row}");
                (ride, split) = (step.ride, step.split);
                settled_at = split.map(|_| now);
            }
            Err(error) => assert_eq!((error, &row["error"]), (Error::NotAllowedNow, &Value::from("not_allowed_now")), "{row}"),
        }
        assert_eq!(ride.state, state(&row["state"]), "{row}");
        assert_eq!(Some(ride.ended_at), row["ended_at"].as_i64(), "{row}");
        assert_eq!(ride.ended_by == EndedBy::Timeout, row["ended_by"] == "timeout", "{row}");
        assert_eq!(ride.deadline(), row["deadline_at"].as_i64(), "{row}");
        assert_eq!(settled_at, row["settled_at"].as_i64(), "{row}");
        assert_eq!(split, bps(&row["refund_bps"]).map(|b| Split::by_share(ride.fare, b).unwrap()), "{row}");
    }
}

#[test]
fn two_full_panels_fit_before_the_deadline() {
    let v = vectors();
    let t = |key: &str| v["worst_case"][key].as_i64().unwrap_or_else(|| panic!("{key}"));
    use clocks::*;
    assert_eq!(t("agree_closed"), AGREE_WINDOW);
    let first = FIRST_DRAW_AFTER;
    let second = first + PANEL_SEATING + PANEL_VOTING + PANEL_OPENING + REDRAW_AFTER;
    for (round, drawn) in [("round_0", first), ("round_1", second)] {
        assert_eq!(t(&format!("{round}_drawn")), drawn);
        assert_eq!(t(&format!("{round}_seating_closed")), drawn + PANEL_SEATING);
        assert_eq!(t(&format!("{round}_voting_closed")), drawn + PANEL_SEATING + PANEL_VOTING);
        assert_eq!(t(&format!("{round}_opening_closed")), drawn + PANEL_SEATING + PANEL_VOTING + PANEL_OPENING);
    }
    assert_eq!(t("dispute_deadline"), DISPUTE_DEADLINE);
    assert!(t("round_1_opening_closed") < DISPUTE_DEADLINE);
}

#[test]
fn legal_and_refused_events() {
    const OFFER: u64 = 355;
    let v = vectors();
    // Only the app has these.
    let legal: Vec<&Value> = rows(&v, "/transitions/legal").iter().filter(|r| r["event"] != "safety_report").collect();
    let mut used = 0;
    for from in rows(&v, "/transitions/states").iter().filter(|s| *s != "safety_hold") {
        for name in rows(&v, "/transitions/events").iter().filter(|e| *e != "safety_report") {
            let event = match name.as_str().unwrap() {
                "driver_accepts" => Event::DriverAccepts,
                "driver_arrives" => Event::DriverArrives,
                "start" => Event::Start,
                "end" => Event::End,
                "cancel" => Event::Cancel,
                "all_good" => Event::AllGood,
                "report" => Event::Report { asked: OFFER },
                "offer" => Event::Offer { refund: OFFER },
                "accept_offer" => Event::AcceptOffer { refund: OFFER },
                "ask_panel" => Event::AskPanel,
                "concede" => Event::Concede,
                other => panic!("unknown event {other}"),
            };
            for (by, actor) in [("rider", Actor::Rider), ("driver", Actor::Driver)] {
                let mut ride = entered(state(from), 0);
                (ride.rider_offer, ride.driver_offer) = (Some(OFFER), Some(OFFER));
                // After the driver may leave, before any other clock but the search.
                let now = if ride.state == State::Searching { 1 } else { clocks::DRIVER_MAY_LEAVE_AFTER };
                let got = ride.apply(event, actor, now);
                let same_event: Vec<&Value> = legal.iter().copied().filter(|r| r["from"] == *from && r["event"] == *name).collect();
                let label = format!("{from} {name} by {by}");
                match same_event.iter().find(|r| r["by"] == by) {
                    Some(row) => {
                        used += 1;
                        let step = got.unwrap_or_else(|e| panic!("{label}: {e:?}"));
                        assert_eq!(step.ride.state, state(&row["to"]), "{label}");
                        if let Some(refund) = bps(&row["refund_bps"]) {
                            assert_eq!(step.split, Split::by_share(ride.fare, refund), "{label}");
                        }
                    }
                    None if same_event.is_empty() => assert_eq!(got, Err(Error::NotAllowedNow), "{label}"),
                    None => assert_eq!(got, Err(Error::WrongActor), "{label}"),
                }
            }
        }
    }
    assert_eq!(used, legal.len(), "every legal row was exercised");
}

#[test]
fn guards() {
    let v = vectors();
    let leave = &v["guards"]["driver_leaves_after_arriving"];
    let t = |key: &str| leave[key].as_i64().unwrap();
    let ride = entered(State::Arrived, t("arrived_at"));
    assert_eq!(leave["error"], "too_early");
    assert_eq!(ride.apply(Event::Cancel, Actor::Driver, t("refused_until")), Err(Error::TooEarly));
    assert!(ride.apply(Event::Cancel, Actor::Driver, t("allowed_from")).is_ok());

    let offers = &v["guards"]["offers"];
    let ride = Ride { fare: cents(&offers["fare_cents"]), ..entered(State::Agreeing, 0) };
    let offer = |refund| ride.apply(Event::Offer { refund }, Actor::Driver, 0).map(|_| ());
    for amount in offers["accepted_cents"].as_array().unwrap() {
        assert_eq!(offer(cents(amount)), Ok(()), "{amount}");
    }
    // Negative amounts cannot be written in this crate's types.
    for amount in offers["refused_cents"].as_array().unwrap().iter().filter_map(Value::as_u64) {
        assert_eq!(offer(amount), Err(Error::InvalidRefund), "{amount}");
        let ended = entered(State::Ended, 0);
        assert_eq!(ended.apply(Event::Report { asked: amount }, Actor::Rider, 0), Err(Error::InvalidRefund));
    }

    let changed = &v["guards"]["accept_changed_offer"];
    assert_eq!(changed["error"], "offer_changed");
    assert_eq!(v["guards"]["accept_own_or_missing_offer_error"], "not_allowed_now");
    let mut ride = Ride { fare: cents(&changed["fare_cents"]), ..entered(State::Agreeing, 0) };
    let accept = |ride: &Ride, by, refund| ride.apply(Event::AcceptOffer { refund }, by, 0).map(|step| step.split.unwrap().rider);
    let last = cents(&changed["accepted_cents"]);
    assert_eq!(accept(&ride, Actor::Rider, last), Err(Error::NotAllowedNow), "missing");
    for amount in changed["offers_cents"].as_array().unwrap() {
        ride = ride.apply(Event::Offer { refund: cents(amount) }, Actor::Driver, 0).unwrap().ride;
    }
    assert_eq!(accept(&ride, Actor::Driver, last), Err(Error::NotAllowedNow), "own");
    for amount in changed["refused_cents"].as_array().unwrap() {
        assert_eq!(accept(&ride, Actor::Rider, cents(amount)), Err(Error::OfferChanged), "{amount}");
    }
    assert_eq!(accept(&ride, Actor::Rider, last), Ok(last));
}
