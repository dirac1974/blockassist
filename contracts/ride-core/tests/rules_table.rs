//! `core/rules/ride-rules.json` is the source of truth: every constant and every transition of
//! this crate is compared with it, and nothing outside the table may be possible.

use ride_core::*;
use serde_json::Value;

const T0: i64 = 1_800_000_000;
const FARE: u64 = 1_420;
const OFFER: u64 = 300;
const BEST_OFFER: u64 = 400;

fn rules() -> Value {
    serde_json::from_str(include_str!("../../../core/rules/ride-rules.json")).unwrap()
}

#[test]
fn constants_match_the_table() {
    let r = rules();
    let int = |path: &str| r.pointer(path).and_then(Value::as_i64).unwrap_or_else(|| panic!("{path}"));
    assert_eq!(int("/version"), i64::from(RULES_VERSION));

    let expected = [
        ("offerTimeout", clocks::OFFER_TIMEOUT),
        ("acceptTimeout", clocks::ACCEPT_TIMEOUT),
        ("driverMayLeaveAfter", clocks::DRIVER_MAY_LEAVE_AFTER),
        ("noProgressTimeout", clocks::NO_PROGRESS_TIMEOUT),
        ("tripTimeout", clocks::TRIP_TIMEOUT),
        ("payoutAfterEndedByPerson", clocks::PAYOUT_AFTER_ENDED_BY_PERSON),
        ("payoutAfterEndedByTimeout", clocks::PAYOUT_AFTER_ENDED_BY_TIMEOUT),
        ("agreeWindow", clocks::AGREE_WINDOW),
        ("panelSeating", clocks::PANEL_SEATING),
        ("panelVoting", clocks::PANEL_VOTING),
        ("panelOpening", clocks::PANEL_OPENING),
        ("disputeDeadline", clocks::DISPUTE_DEADLINE),
    ];
    let table = r["clocks"].as_object().unwrap();
    assert_eq!(table.len(), expected.len(), "a clock was added to or removed from the table");
    for (name, value) in expected {
        assert_eq!(table[name].as_i64(), Some(value), "{name}");
    }

    assert_eq!(int("/fare/minimumCents") as u64, MIN_FARE_CENTS);
    assert_eq!(int("/fare/maximumCents") as u64, MAX_FARE_CENTS);
    assert_eq!(int("/fare/platformFeeBps"), 0);
    assert_eq!(int("/panel/seats") as usize, SEATS);
    assert_eq!(int("/panel/quorum") as usize, QUORUM);
    assert_eq!(int("/panel/maxRedraws") as u8, MAX_REDRAWS);
    let choices: Vec<u16> = r["panel"]["choicesBps"].as_array().unwrap().iter().map(|v| v.as_u64().unwrap() as u16).collect();
    assert_eq!(choices, CHOICES_BPS);
}

fn state(name: &str) -> State {
    match name {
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

const EVENTS: [(&str, Event); 15] = [
    ("driver_accepts", Event::DriverAccepts),
    ("driver_arrives", Event::DriverArrives),
    ("start", Event::Start),
    ("end", Event::End),
    ("cancel", Event::Cancel),
    ("all_good", Event::AllGood),
    ("report", Event::Report { asked: OFFER }),
    ("offer", Event::Offer { refund: OFFER }),
    ("accept_offer", Event::AcceptOffer { refund: OFFER }),
    ("concede", Event::Concede),
    ("ask_panel", Event::AskPanel),
    ("verdict", Event::Verdict { refund_bps: 5_000 }),
    ("redraw", Event::Redraw),
    ("panel_fails", Event::PanelFails(PanelFailure::PoolTooSmall)),
    ("timeout", Event::Timeout),
];
const ACTORS: [Actor; 4] = [Actor::Rider, Actor::Driver, Actor::Clock, Actor::Panel];

fn actors(by: &str) -> Vec<Actor> {
    by.split('|')
        .flat_map(|name| match name {
            "rider" => vec![Actor::Rider],
            "driver" => vec![Actor::Driver],
            "clock" => vec![Actor::Clock],
            "panel" => vec![Actor::Panel],
            "other side" => vec![Actor::Rider, Actor::Driver],
            other => panic!("unknown actor {other}"),
        })
        .collect()
}

/// A ride in `state` for which every guard of the table holds.
fn ride_in(state: State) -> Ride {
    Ride {
        state,
        accepted_at: T0,
        arrived_at: T0,
        started_at: matches!(state, State::InTrip | State::Ended | State::Agreeing | State::Panel).then_some(T0),
        ended_at: T0,
        reported_at: T0,
        rider_offer: Some(OFFER),
        driver_offer: Some(OFFER),
        highest_driver_offer: Some(BEST_OFFER),
        ..Ride::booked(Booking::OpenOffer, FARE, T0)
    }
}

/// Past every wait a person may have, before every deadline except the 5-minute search.
fn people_time(state: State) -> i64 {
    if state == State::Searching {
        T0 + 1
    } else {
        T0 + clocks::DRIVER_MAY_LEAVE_AFTER
    }
}

#[test]
fn exactly_the_transitions_of_the_table_are_possible() {
    let r = rules();
    // Only the app has a safety hold.
    let rows: Vec<&Value> = r["transitions"].as_array().unwrap().iter().filter(|row| row["event"] != "safety_report").collect();
    let text = |row: &Value, key: &str| row[key].as_str().unwrap_or_else(|| panic!("{row}: {key}")).to_owned();
    for row in &rows {
        assert!(EVENTS.iter().any(|(name, _)| *name == text(row, "event")), "unknown event in {row}");
    }

    let states: Vec<&str> = r["states"].as_array().unwrap().iter().map(|s| s.as_str().unwrap()).filter(|s| *s != "safety_hold").collect();
    assert_eq!(states.len(), 9);
    let mut possible = 0;
    for from_name in states {
        let from = state(from_name);
        for (event_name, event) in EVENTS {
            for by in ACTORS {
                let ride = ride_in(from);
                let now = match (event, ride.deadline()) {
                    (Event::Timeout, Some(at)) => at,
                    _ => people_time(from),
                };
                let row = rows.iter().find(|row| {
                    text(row, "from").split('|').any(|s| s == from_name)
                        && text(row, "event") == event_name
                        && actors(&text(row, "by")).contains(&by)
                });
                let got = ride.apply(event, by, now);
                let label = format!("{from_name} + {event_name} by {by:?}");
                match row {
                    Some(row) => {
                        possible += 1;
                        let step = got.unwrap_or_else(|e| panic!("{label}: {e:?}"));
                        assert_eq!(step.ride.state, state(&text(row, "to")), "{label}");
                        let refund = match &row["refundBps"] {
                            Value::Null => None,
                            Value::String(s) if s == "offer" => Some(OFFER),
                            Value::String(s) if s == "median" => Some(FARE / 2),
                            Value::String(s) if s == "fallback" => Some(BEST_OFFER),
                            v => Some(v.as_u64().unwrap() * FARE / 10_000),
                        };
                        assert_eq!(step.split.map(|s| s.rider), refund, "{label}");
                        assert_eq!(step.split.map(|s| s.rider + s.driver), refund.map(|_| FARE), "{label}");
                        if row["endedBy"].is_string() {
                            let by = if row["endedBy"] == "person" { EndedBy::Person } else { EndedBy::Timeout };
                            assert_eq!(step.ride.ended_by, by, "{label}");
                        }
                    }
                    // The table writes the panel's deadline as `panel_fails`; here it is a timeout.
                    None if from == State::Panel && event == Event::Timeout && by == Actor::Clock => {
                        assert_eq!(got.unwrap().split.map(|s| s.rider), Some(BEST_OFFER));
                    }
                    None => assert!(
                        matches!(got, Err(Error::NotAllowedNow | Error::WrongActor)),
                        "{label} is not in the table but gave {got:?}"
                    ),
                }
            }
        }
    }
    assert_eq!(possible, 32, "rows of the table, expanded by state and actor");
}

#[test]
fn timeouts_use_the_clock_named_in_the_table() {
    let r = rules();
    for row in r["transitions"].as_array().unwrap().iter().filter(|row| row["event"] == "timeout") {
        let mut ride = ride_in(state(row["from"].as_str().unwrap()));
        let names: Vec<&str> = row["clock"].as_str().unwrap().split('|').collect();
        for name in &names {
            if name.ends_with("ByTimeout") {
                ride.ended_by = EndedBy::Timeout;
            }
            let at = T0 + r["clocks"][name].as_i64().unwrap();
            assert_eq!(ride.deadline(), Some(at), "{row}");
            assert_eq!(ride.apply(Event::Timeout, Actor::Clock, at - 1), Err(Error::TooEarly), "{row}");
            assert!(ride.apply(Event::Timeout, Actor::Clock, at).is_ok(), "{row}");
        }
    }
    let named = Ride::booked(Booking::NamedDriver, FARE, T0);
    assert_eq!(named.deadline(), Some(T0 + r["clocks"]["acceptTimeout"].as_i64().unwrap()));
}
