// The chain of the town: LiteSVM, one JSON line in, one JSON line out, over standard input and output only.
// It opens no port and no file. Time is whatever the town sets, but it never goes back.
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use litesvm::LiteSVM;
use serde_json::{json, Value};
use solana_account::Account;
use solana_address::Address;
use solana_clock::Clock;
use solana_hash::Hash;
use solana_transaction::versioned::VersionedTransaction;
use std::collections::VecDeque;
use std::io::{BufRead, Write};

// On a real network a signature is good for 150 blocks, about a minute.
const BLOCKHASH_SECONDS: i64 = 90;

struct Chain {
    svm: LiteSVM,
    recent: VecDeque<(Hash, i64)>,
    // While the town is founded, accounts can be written directly. Afterwards only transactions change them.
    founded: bool,
}

type Answer = Result<Value, String>;

fn text(v: &Value) -> Result<&str, String> {
    v.as_str().ok_or_else(|| "expected a text".into())
}
fn key(v: &Value) -> Result<Address, String> {
    text(v)?.parse().map_err(|e| format!("not an address: {e:?}"))
}
fn bytes(v: &Value) -> Result<Vec<u8>, String> {
    B64.decode(text(v)?).map_err(|e| e.to_string())
}

impl Chain {
    fn new() -> Self {
        // `recent` takes the place of LiteSVM's own check, which knows only the very latest blockhash.
        let svm = LiteSVM::new().with_blockhash_check(false).with_transaction_history(100_000);
        let first = svm.latest_blockhash();
        Chain { svm, recent: VecDeque::from([(first, i64::MIN)]), founded: false }
    }

    fn time(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }

    fn next_block(&mut self) {
        let mut clock = self.svm.get_sysvar::<Clock>();
        clock.slot += 1;
        let time = clock.unix_timestamp;
        self.svm.set_sysvar(&clock);
        self.svm.expire_blockhash();
        self.recent.push_back((self.svm.latest_blockhash(), time));
        self.forget_old();
    }

    fn forget_old(&mut self) {
        let oldest = self.time().saturating_sub(BLOCKHASH_SECONDS);
        while self.recent.front().is_some_and(|(_, at)| *at < oldest) {
            self.recent.pop_front();
        }
    }

    fn set_time(&mut self, to: i64) -> Answer {
        let mut clock = self.svm.get_sysvar::<Clock>();
        if to < clock.unix_timestamp {
            return Err("time never goes back".into());
        }
        clock.unix_timestamp = to;
        self.svm.set_sysvar(&clock);
        self.forget_old();
        Ok(Value::Null)
    }

    fn blockhash(&mut self) -> Answer {
        if self.recent.is_empty() {
            self.next_block();
        }
        Ok(json!(self.recent.back().map(|(hash, _)| hash.to_string())))
    }

    fn set(&mut self, p: &Value) -> Answer {
        if self.founded {
            return Err("accounts are changed by transactions only".into());
        }
        let account = Account {
            lamports: p[1].as_u64().ok_or("no lamports")?,
            data: bytes(&p[2])?,
            owner: key(&p[3])?,
            executable: p[4].as_bool().unwrap_or(false),
            rent_epoch: u64::MAX,
        };
        self.svm.set_account(key(&p[0])?, account).map_err(|e| format!("{e:?}"))?;
        Ok(Value::Null)
    }

    fn get(&self, p: &Value) -> Answer {
        let one = |k: &Value| -> Answer {
            Ok(self.svm.get_account(&key(k)?).map_or(Value::Null, |a| {
                json!({ "lamports": a.lamports, "owner": a.owner.to_string(), "data": B64.encode(&a.data) })
            }))
        };
        p.as_array().ok_or("expected a list")?.iter().map(one).collect::<Result<Vec<_>, _>>().map(Value::from)
    }

    fn send(&mut self, p: &Value) -> Answer {
        let tx: VersionedTransaction = bincode::deserialize(&bytes(&p[0])?).map_err(|e| e.to_string())?;
        let hash = *tx.message.recent_blockhash();
        if !self.recent.iter().any(|(known, _)| *known == hash) {
            return Ok(json!({ "ok": false, "old": true }));
        }
        let sent = self.svm.send_transaction(tx);
        self.next_block();
        Ok(match sent {
            Ok(m) => json!({
                "ok": true, "units": m.compute_units_consumed,
                "inner": m.inner_instructions.iter().flatten().map(|i| B64.encode(&i.instruction.data)).collect::<Vec<_>>(),
            }),
            Err(f) => json!({ "ok": false, "err": format!("{:?}", f.err), "logs": f.meta.logs }),
        })
    }

    fn run(&mut self, q: &Value) -> Answer {
        let p = &q["params"];
        match text(&q["method"])? {
            "time" => Ok(json!(self.time())),
            "setTime" => self.set_time(p[0].as_i64().ok_or("no time")?),
            "blockhash" => self.blockhash(),
            "rent" => Ok(json!(self.svm.minimum_balance_for_rent_exemption(p[0].as_u64().ok_or("no size")? as usize))),
            "set" => self.set(p),
            "founded" => {
                self.founded = true;
                Ok(Value::Null)
            }
            "get" => self.get(p),
            "send" => self.send(p),
            other => Err(format!("unknown method {other}")),
        }
    }
}

fn main() {
    let mut chain = Chain::new();
    let mut out = std::io::stdout();
    // Ends when the town closes its side.
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let answer = match serde_json::from_str(&line).map_err(|e| e.to_string()).and_then(|q: Value| chain.run(&q)) {
            Ok(result) => json!({ "result": result }),
            Err(error) => json!({ "error": error }),
        };
        if writeln!(out, "{answer}").and_then(|()| out.flush()).is_err() {
            return;
        }
    }
}
