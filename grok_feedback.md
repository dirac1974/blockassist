# Grok Feedback & Deployment Status Log

**Last full rewrite**: 2026-05-25 (post Sprint-2). This document is the canonical historical log for AI-driven work to date. Per-commit entries below should be appended above the older sprint summaries when new work lands.

---

## 2026-12-25 — RIDE-015, the low points left from RIDE-014

**Commit SHA**: 0add027 to the commit that adds this entry
**Date**: 2026-12-25
**Agent**: Claude (driver side)
**Task ID**: RIDE-015
**Changes Made**: (1) With two tabs, a step could be reported as done although nothing was sent, if the other tab had ended the decision meanwhile. All eight kinds of steps that were tried had this, not only "Accept". Now it is done only if the chain shows it. Otherwise the person reads one of the sentences that were there before: nothing was sent, we do not know yet, or it is not possible now. (2) The journeys notice a time that is gone from a page or stands somewhere else. (3) Tests that failed by chance on a busy computer: one test of the app waited fixed times and now waits for the moment it is about; another one looked for a state that can be over between two looks, and now holds it; the town checks `TOWN_MOST` before it loads everything else (about 0.4 seconds instead of 3 to 4); and the journeys with the town do a check again, twice at most, if the ride on the chain or the neighbors' cases have changed during it, and do not skip once more when the other person was faster. No limit was raised, and in practice mode nothing is done again. The independent review of 87f5e30 found nothing that blocks a merge and three points, all fixed: (a) A journey did a check again after any change in the saved rides, also if a reload had lost one. Now every ride and case from before must still be there and none may have gone back (`wentOn` in `app/e2e/lib/town.mjs`). (b) If the other tab's own decision took the place of a step that had gone out, and the town then gave no new block, a driver read that nothing was sent. Now the phone remembers what is still out, and says that we do not know yet. (c) The journey about a lost thing accepted a page that never says that there is no answer yet; with the town it wants that sentence, or an answer or a payment. Found on the way: the journey about a safety note failed if the driver ended the trip in that moment, because the app then reads the ride again. Only that reading is accepted, and only if the ride has gone on.
**Test Results**: Core 475, app 1101 (57 more need a running town), app against a live town 505 of 505 in CI, town 160, 1 skipped in CI on Linux and Windows. On this computer one of the 160 failed: it locks a file with PowerShell, and PowerShell did not even start for a plain word. Journeys on this computer: 61 of 61 in practice, three times, and with the test program 66 of 66 twice, then 65 of 66: the one about the safety note, which is fixed and passed when it was run again. CI - Town was red three times on the way, and the causes are fixed: a journey (65 of 66) in which the rider answered and paid before the test looked, one (65 of 66) in which the rider reported the problem before the test skipped to it, and a test from RIDE-014 with two tabs (494 of 495), which also failed in 1 of 40 tries here; 80 of 80 pass now. The reviewer's repeat: 12 of 120 yeses reported as done with nothing on the chain before, none now. 17 of the first 25 new tests for (1) failed with the old code, and 4 of 12 for (2). The races were provoked with a slow tap: cancelling (two journeys), two tabs, Back, a booking on the price page, driving (four journeys) and agreeing on a problem failed with the old journeys and pass with the new ones. Each new rule of (1) and (2) was taken out once, and a test fails for each; two of them only after a new test. After the review: with the old rule 18 of 18 losses and steps back went unnoticed in the new `goesOn.test.ts`; three of eight steps failed for (b); a page without the sentence passed the old journey for (c) and fails the new one. The new rules were taken out one at a time too, and a test fails for each; three of them only after a new test.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: If the town says "arrived" but refuses every start, the phone goes on trying for as long as it is open. Measured with one tab: one try and three saves about every 20 seconds, because each try waits for the next answer of the town. That is harmless, so it was left. Older than this task: if a yes fails and the driver then says no, the rider's data stay on the driver's phone until the request runs out, about 3 minutes by the code, not timed. Not tried on a real phone.
**Grok Feedback / Questions**: None new.

## 2026-12-25 — RIDE-014, five faults between two tabs with the test program

**Commit SHA**: 42c9173 to the commit that adds this entry
**Date**: 2026-12-25
**Agent**: Claude (driver side)
**Task ID**: RIDE-014
**Changes Made**: The three open ones. (1) A booking that one tab had sent could be left out, if the newer tab did not know that and one of them had given it up. (2) An old case that one tab had taken out came back from a sleeping tab, and its practice credit counted twice. (3) If the town told two tabs different pasts, they saved without end. They come to rest now, and one says that something is wrong with the town. Then every rule of these fixes was taken out once to see a test fail. Five lines that no test had noticed were deleted as not needed, and that was a mistake for three of them. The independent check found two: "Begin again" stayed set in the other tab, and the next restart of the town took the ride list away unasked; and a tab that was slow to look at an offer put it in the place of the next one, and both were gone. The third had the same effect in a tab that is behind. The lines are back, each with a test. Found on the way, and older than this task: the ride list could also be taken away if only one tab took the town for a new one and was closed. In the journeys, a countdown may now be one minute apart, like a time.
**Test Results**: Core 475, app 1023 (57 more need a running town), app against a live town 468 of 468, town 160, 1 skipped. Journeys in CI: 66 of 66 with the test program, on both runs of 4237584. On a fully loaded computer: 61 of 61 in practice, 63 of 66 with the test program, and the journey with two tabs 5 of 5. The three stopped because the ride or the town went on by itself while the test was still looking, and passed when they were run again. Four start tests of the town ran into their 30 seconds there; the count is from CI. The tests for (1) to (3) failed first with the old code, and so did those for the lines that are back. The reviewer's repeats with the fix: 72 times "Begin again", no list lost; 20 times two offers, none gone. More than 90 removals, one at a time: each rule of these fixes that is there now is noticed by a test, about 20 of them only after a better one.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: Taps on yes in both tabs within a few milliseconds can both sign (10 of 160 tries). The program takes one, no money moves, and both tabs show the ride; left as it is. If the town says "arrived" but refuses every start, the phone goes on trying; probably the same with one tab, not measured. In practice mode two tabs that save at once can still lose a change. If both tabs close in the same moment, the last one to save wins. Not tried on a real phone.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-014, a driver's two tabs with the test program

**Commit SHA**: e2a3e2d and the commit that adds this entry
**Date**: 2026-12-24
**Agent**: Claude (driver side)
**Task ID**: RIDE-014
**Changes Made**: The recheck found that an offer the driver had already accepted came back, with the rider's first name and places, if the other tab saved in the same moment. That came from the entry below. A declined offer did the same, and that is older. Now the address of every request that is over is remembered (accepted, declined, taken back, too late, or the driver has stopped), in the list that already held dropped bookings. No tab brings one back, nor do the news. `app/src/adapters/town/join.ts` has one table with every field of the saved data, which tab wins and why. The app runs that table, and a new field does not compile without a rule. Closed on the way: online or offline, name and next trip count where they were set last; what one tab erased of a rider is erased in both; a ride stands where it is further on the chain; a problem that was told, the driver's own words, "seen", stepping aside from a case and the thanks for an answer are kept; money is read again if two tabs differ. An offer that arrived while the driver was stopping was saved; it is not any more.
**Test Results**: Core 475, app 998 (57 more need a running town), app against a live town 443 of 443, town 160, 1 skipped. Journeys: 61 of 61 in practice, 66 of 66 with the test program, and the journey with two tabs 5 more times with it. New: a driver with two tabs who does what fixed dice say, 24 runs side by side in about 17 seconds. It passes, also with 240 other dice, and fails with the old code. Four of the new tests in `tabs.test.ts` fail with the old code too; `join.test.ts` tests the new table and cannot run with it.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: Not done, because work was paused: taking the new rules out one at a time to see that a test notices. A yes that was sent but is not on the chain yet does not remove the offer, because it can still fail. The list of addresses only grows, by 44 letters for each request. If both tabs close in the same moment, the last one to save wins. In practice mode two tabs that save at once can still lose a change.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-014, two tabs with the test program

**Commit SHA**: 353c483 to the commit that adds this entry
**Date**: 2026-12-24
**Agent**: Claude (driver side)
**Task ID**: RIDE-014
**Changes Made**: Found by the recheck, and older than this task. If two tabs saved at the same moment, the one that had saved more often won, and a ride that only the other tab knew was gone from the phone although its booking had been sent and paid. Now whatever only one tab knows is joined in both directions and saved, also if one of them has just signed out. Found on the way and fixed: (1) a booking that had failed could come back from the other tab; the addresses of such bookings are remembered, unless something of them was sent. (2) That something was sent, or that a decision is over, could be forgotten. (3) A ride could go back to an earlier state and stay there until the app was opened again; the phone reads it again now. (4) A price that one tab had just shown could be gone when the other tab saved. Second point: what a rider wrote about an old held ride stayed on the phone of a driver who never came back. It goes after 10 days, the longest that a payment and a problem can last.
**Test Results**: Core 475, app 977 (57 more need a running town), app against a live town 422 of 422, town 160, 1 skipped. Journeys: 61 of 61 in practice, 66 of 66 with the test program, and the journey with two tabs 8 more times with it. The new tests fail with the old code. The reviewer's attack, 36 tries: none lost, no tab that goes on saving. The price, if the other tab saves once in that moment: gone in 17 of 40 tries with the old code, in none of 160 now. 22 rules were removed one at a time: 14 were noticed at once, 7 after a better test, and one was not needed and is gone.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: "Two tabs show one ride" failed once in CI - Town (run 51668732060): the app went from the booking back to the price page and booked nothing. That is what (4) does, so it is the likely cause; the run itself cannot prove it. If a phone does not know a ride of its own that is on the chain, it still cannot read it again: the account holds only a hash of the terms, and the town never gives out what it was told. That needs a new call to the town and is not built; the app says that something is wrong with the test program. In practice mode two tabs that save at once can still lose a ride or a price; no money is anywhere else then.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-014, after the independent review

**Commit SHA**: 3279bb6 to the commit that adds this entry
**Date**: 2026-12-24
**Agent**: Claude (driver side)
**Task ID**: RIDE-014
**Changes Made**: The review found eight things. (1) A trip that was under way when it was held, and ended before the app was opened again, had its 72 hours counted from the old end; after 86 hours it was paid at once. They count from the opening now, and the time it ended stays the true one. (2) After Back, the safety page still said "The note is on this phone", also when the note was deleted. It says so only until the page is left, and only while that note exists. (3) After a refund the page said that the ride was paid. (4) Two tabs that saved at the same moment could lose a note or bring a deleted one back. Notes are joined by id now, for each person and in both modes, and the ids of deleted ones are remembered without any content. A tab also looks again at what is saved after another one has changed it: an older state could stay there if the other tab was closed. (5) Copies of damaged data hold no notes any more, also the copies that exist already. (6) An old hold ends only when its person opens the app in that mode, not when somebody else does. Riders are still erased for drivers who are signed out. (7) The safety page is called "Help" in the browser's tab and history. (8) The two tests about two cases at most wait for no particular luck in the draw.
**Test Results**: Core 475, app 954 (57 more need a running town), app against a live town 401 of 401, town 160, 1 skipped. Journeys: 61 of 61 in practice, 66 of 66 with the test program. The tests for 1, 2, 4, 5 and 6 fail with the old code, and the journey fails with the old words and the old title. For 8, 168 phones on a real town: never three cases, and two open on each of the 132 phones that were drawn twice. 32 rules were removed one at a time: 20 were noticed at once, 11 after a better test, and one was not needed and is gone.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: If somebody's saved data is damaged, their notes are lost with it: bringing good ones back would need changes at three places in each mode. The address `/safety/` with the number of the ride stays in the browser's history. A deleted note leaves its random number in the saved data. If both tabs are closed in the same moment, before one has heard the other, the last one to save still wins. Practice time runs ahead while a car drives, so the 72 hours in practice can be a few minutes shorter by the clock on the wall, as before.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-014, a safety report is a note on the person's own phone

**Commit SHA**: the commit that adds this entry
**Date**: 2026-12-24
**Agent**: Claude (driver side)
**Task ID**: RIDE-014
**Changes Made**: The hold after a safety report is gone from `core`, the app and the town, as the owner decided. Whoever felt in danger can keep a note on this phone (time, car, plate, places). It changes no ride, clock or problem, nothing is sent to the town, and it is on one page only. The app says before and after that the payment goes on, with the name and the day, and that asking for money back can be guessed. A driver's note says nothing about the rider and explains why. Before the ride the safety page offers the ordinary Cancel. After the end the car's details and 911 stay within one tap. A fare that an earlier version put on hold gets a full new payment time; an open question about money goes on with the time it had left. The receipt says after how many days this ride was paid, not what the rule says today.
**Test Results**: Core 475, app 940 (57 more need a running town and run in CI), town 160, 1 skipped. Journeys: 60 of 60 in practice, 65 of 65 with the test program and its 72 hours. One journey compares every page of both people with and without a note. The old holds are tested with worlds that the previous version really saved. 41 rules were removed one at a time: 39 were noticed at once, one needed a better test, and one was not needed and is gone.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: On Windows in CI the older test "asks for no third case when the app was closed while one was looked for" failed once. It needed one of six people to be drawn twice; the entry above changes the test. A driver who was attacked has less for the police afterwards, because the note may not name the rider. With the town, the page of the played driver cannot be looked at, so there the check is that nothing is sent. For somebody who is signed out, the new payment time started when the new version first opened (changed in the entry above). Not checked on a real phone or by a native Spanish speaker, and nobody who works with victims has been asked.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-013, the town's head start

**Commit SHA**: afabdd1 to 8ba7498
**Date**: 2026-12-24
**Agent**: Claude (Lead Smart Contract Engineer)
**Task ID**: RIDE-013
**Changes Made**: Found by the independent review. The town's clock starts in the past so that the public random numbers for its draws exist already. A skip to a payment now takes three days of that head start instead of one, so 60 days were used up after about 20 rides; then no neighbors could be drawn and the 7-day rule decided. The clock now starts 180 days ago. The page of a ride without a draw also says to start the test program again if it happens again. The recorded answers were made again; they had been out of date in other lines too.
**Test Results**: A new test pays 20 rides and then asks neighbors: it fails with 60 days ("not_published") and passes with 180. Town 162 (1 skipped), app 927 (60 skipped), app against a live town 396 (2 skipped), journeys with the test program 63 of 63. A first live run is not counted: its town was stopped by mistake while it ran.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: The head start still ends, after about 60 paid rides or 18 with the longest dispute. The town does not warn before, and the page gives one text for every reason why no number came.
**Grok Feedback / Questions**: none

## 2026-12-24 — RIDE-013, drivers are paid after 72 hours

**Commit SHA**: the commit that adds this entry
**Date**: 2026-12-24
**Agent**: Claude (Lead Smart Contract Engineer)
**Task ID**: RIDE-013
**Changes Made**: A driver is paid automatically 72 hours after the ride instead of 24, also if a person ended it, in the shared rules, `ride-core`, the draft `rides` program, `core`, the app and the town. `ride-rules.json` keeps its two numbers, one for each way a trip can end; they are equal now. The app names the day ("Yours on Sunday at 5:12 PM") and takes "3 days" from the rule, in both languages. `ride-core` no longer has the safety hold it never used. The IDL is unchanged. The town uses the programs of run 51697456841.
**Test Results**: Rust 85, Anchor 227, SDK 155 (16 skipped) and 16 on a validator, core 546, app 927 (60 skipped), town 161 (1 skipped), app against a live town 396 (2 skipped). Journeys: 61 of 61 in practice, 63 of 63 with the test program. Payment is tested at 72 hours and one second before in Rust, in the program on bankrun, in core, in practice mode and in the town. 5 rules were removed from the program and 12 from core and the app, one at a time; a test noticed each. CI - Town failed once before that, in a journey that changed saved data while the app was open; it closes the app first now.
**Deployment Status Update**: None. Nothing deployed or merged. The programs run on local validators only.
**Issues / Blockers**: A rider who does nothing still pays the whole fare. A driver with 8 rides a day can have up to $227 more waiting, and some may press riders for the tap. The longest ride is no longer than before, less than 11 days, so lists (30 days), claims and panel clocks hold. No figure about staged disputes changes; helpers can keep finished rides ready for three days instead of one. The app's safety hold goes in RIDE-014, not here. The Spanish was not read by a native speaker.
**Grok Feedback / Questions**: Not approved, so not built: a button for more time, and taking "All good" back.

## 2026-12-24 — RIDE-012, a journey that failed by chance

**Commit SHA**: 643237e
**Date**: 2026-12-24
**Agent**: Claude (lead)
**Task ID**: RIDE-012
**Changes Made**: The journey about a pickup that was erased too early changed the saved data while the app was still open. If an answer from the town came late, the app saved its own copy over the change, and the journey waited for a page that could not come (run 51691905508). The journey now closes the app first. The app itself is unchanged.
**Test Results**: Reproduced with answers slowed by 1.5 s: the old way fails, the new one keeps the change. Driving journeys 5 of 5 in practice and 5 of 5 with the town.
**Deployment Status Update**: none
**Issues / Blockers**: Other journeys also change saved data by hand while the app is open (04, 06, 07, 14, 16, 17). None of them is known to have failed for this reason.
**Grok Feedback / Questions**: none

## 2026-12-24 — RIDE-012, after the second look

**Commit SHA**: the commit that adds this entry
**Date**: 2026-12-24
**Agent**: Claude (driver side)
**Task ID**: RIDE-012
**Changes Made**: The recheck closed the eight findings and found three new ones. (1) A regression in practice: if the phone's clock was set back for a moment while somebody was signed out, the difference counted as time passed, also for a rider's own ride, which was then paid before the rider could report anything. Erasing now keeps a time of its own and never touches the clock of the rides. With the test program the same moment could cost a driver the pickup; it uses the same rule now. (2) In practice, the distance of an ended ride was rounded while the rider still had a complaint to make. It stays exact. (3) Ending a ride whose drop-off was erased asks first.
**Test Results**: App 922 passed without a town, and the town folder 394 passed, 2 skipped with a live one. Core 546, town 160 passed, 1 skipped. Journeys: 61 of 61 in practice, 63 of 63 with the test program. Four new tests fail with the old code. 10 rules were removed one at a time and a test or a journey notices each; three of them only after a better test was written.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: Not changed, and older than this task: for somebody who is signed in to practice, a clock that is set back and corrected still counts the difference as time passed (`wallClock` in `app/src/adapters/sim/engine.ts`; read in the code, not tried).
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-012, after the independent review

**Commit SHA**: the commit that adds this entry
**Date**: 2026-12-24
**Agent**: Claude (driver side)
**Task ID**: RIDE-012
**Changes Made**: The review found ways in which a driver's phone kept a rider after all. Fixed: the next offer of the test program started where the last rider got out; a ride stayed for good if contact was lost or the driver signed out; an open offer stayed after signing out; the safety page explained a hold in other words; the town handed out finished rides again; damaged copies and the data of the other mode kept riders. A ride whose accept is unanswered is no longer erased early. If a wrong clock erases a ride that still goes on, a new page says so and lets the driver give it up or end it. The list of what a driver can still find out is in `docs/rides/SPEC.md`.
**Test Results**: App 914 passed without a town, and the town folder 388 passed, 2 skipped with a live one. Core 546, town 160 passed, 1 skipped. Journeys: 61 of 61 in practice, 61 of 61 with the test program. 71 rules were removed one at a time, and in the end a test or a journey noticed each. The first list of removals was worth less than it looked: one test was already failing, so it seemed to notice everything. The script now refuses to start unless the tests pass. That showed 13 rules that no unit test noticed; 11 have a test now, and two conditions were never needed and are gone. 37 removals of the entry below were repeated the same way and are all noticed.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: Without contact a ride can stay up to 16 hours, because it may still be open. An app that is closed erases nothing until it is opened. A phone whose clock is far ahead while it has no contact can lose the pickup of a ride that still goes on. Not checked on a real phone or by a native Spanish speaker.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-012

**Commit SHA**: the commit that adds this entry
**Date**: 2026-12-24
**Agent**: Claude (driver side)
**Task ID**: RIDE-012
**Changes Made**: Two privacy faults. (1) When a ride is over, the driver's phone erases the rider's name, both places, the way and what the rider needed, on the pages and in what it saves, in practice and with the test program, also in older saved data. The driver reads area, distance, rough time and amount, and "your rider". (2) A driver whose fare is on hold after a safety report no longer reads a reason, and neither does a rider when the driver reported. The hold itself is unchanged.
**Test Results**: App 888 passed without a town, and the town folder 369 passed, 2 skipped with a live one. Core 546, town 154 passed, 1 skipped. Journeys: 60 of 60 in practice, 60 of 60 with the test program. 51 rules were removed one at a time and every removal makes a test or a journey fail; two of them only after a test was corrected. One more was never needed and is gone.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: Practice mode still notes in the saved data who reported, because both sides live on one phone; no page shows it. Not checked on a real phone or by a native Spanish speaker.
**Grok Feedback / Questions**: For the owner: the open points in the log entry of 2026-12-24 about what a driver's phone forgets.

## 2026-12-24 — RIDE-011, six open cases at once

**Commit SHA**: the commit with this entry
**Date**: 2026-12-24
**Agent**: Claude (Lead Smart Contract Engineer)
**Task ID**: RIDE-011
**Changes Made**: A neighbor may hold six open cases at once instead of two, and twelve unsettled ones from 30 days instead of four. **This makes staged disputes about three times as expensive. It does not stop them.** The numbers are in `ride-core` and `ride-rules.json`, and a test compares them. The old numbers hid three things. Twelve releases do not fit in one transaction, so the SDK's `releaseClaims` returns one list for each transaction. The app also used the limit as the number of cases it shows; six at once would be a pile, so it asks for a new one only while fewer than two wait for an answer. A reload at the wrong moment could still bring a third; now it hears the news first, one tab at a time. An independent review found five small things, all fixed: a refused seventh case said "try again", which cannot help; answered cases without a seat still took one of the app's six places; and three passages in the documents and the SDK were wrong or out of date. The town uses the programs of CI run 51662475107.
**Test Results**: 227 Anchor tests, 85 Rust tests, 12 and 4 SDK tests on a validator, 155 SDK unit tests, 546 core tests, 851 app tests, 154 town tests, 360 app tests against a running town, 56 journeys in practice and 60 on the real programs. A claim takes up to 30,206 compute units, a release up to 10,662. 29 rules and limits were removed or changed one at a time in CI (run 51664669204). A test on the chain or against a validator noticed each one. The new rules of the app and the SDK were removed on this computer and noticed too.
**Deployment Status Update**: None. Nothing deployed or merged. A record of claims of the former size could not be read any more; there is none.
**Issues / Blockers**: On lists of 20 + 20, with a fifth of them accomplices, about 40 staged disputes still decide more than half of the real ones. It works only if people really take six cases. Reviewers are not paid for the extra work. No app sends the releases of claims yet; in the town its own service does.
**Grok Feedback / Questions**: For the owner: whether twelve in 30 days is right, and whether the first lists should have about 100 riders and 100 drivers. Both are in `docs/decisions/DECISIONS.md`.

## 2026-12-24 — RIDE-010

**Commit SHA**: c2f8a03
**Date**: 2026-12-24
**Agent**: Claude (Account Engineer)
**Task ID**: RIDE-010
**Changes Made**: "Invite a friend" under Me. It hands out the plain address of the app: by the phone's share window, by copying, or as a square code that a friend's camera reads. No code, name or number is in the link, nothing is counted, and there is no reward. The ready text says that the app is only for practice. The address comes from `EXPO_PUBLIC_APP_LINK`. Without one, or on somebody's own computer, the page says that there is no link yet and how a friend can try the app on this device. Two small packages are new: `expo-clipboard` (copying in the phone apps) and `qr` (the square code, made on the device). In a browser `expo-clipboard` reports a copy even when the browser refused it, so there the browser is asked directly.
**Test Results**: At c2f8a03: 789 app tests, 56 of 56 journeys in plain practice. The five browser checks ran on 7e1f8db, before the last merge of the base. 19 rules were removed one at a time and every removal makes a test fail; one of them only after its test was corrected. A second, unrelated decoder read the square code from the pictures.
**Deployment Status Update**: None. Nothing deployed or merged. No address is set, so today every copy says that there is no link yet.
**Issues / Blockers**: The share window and the clipboard were stand-ins in the journeys. Neither was tried on a real phone, and the square code was not photographed with one. Not checked by a native Spanish speaker. Tests of neighbors on the real programs fail in CI at times, on the base branch too.
**Grok Feedback / Questions**: For the owner: the address, once there is one.

## 2026-12-24 — RIDE-009, a journey that failed by chance

**Commit SHA**: the commit with this entry
**Date**: 2026-12-24
**Agent**: Claude (Core Engineer for the app)
**Task ID**: RIDE-009
**Changes Made**: Tests only. "Their group cannot decide, and another one does" failed in 6 of 230 runs, although the app was right. Three things are now a new try and not a failure: the draw came too late for a second group (the town's reason `too_late`), the person was asked only for the second group, or fewer than three of the ten asked for the second group said yes (read from its account). Any other case without a second group fails. Each of up to five tries is a new person with a town of their own, because in one town the waiting problems get too old together. `groups.test.ts` makes the same distinctions.
**Test Results**: The journey passed 63 of 63 times beside the other neighbor journeys, which all passed too (693 in all). 7 of its 70 tries were new tries, so five in a row by chance is about 1 in 100,000. The person asked only for the second group did not come up there; with fewer waiting problems, in a copy, it came up three times in the journey and three times in the test, and all passed. With a second group that has seats and cannot decide, the journey fails as it should. `groups.test.ts` 30 of 30, all town journeys 48 of 48, plain journeys 46 of 46, app alone 839.

## 2026-12-24 — RIDE-008, order of waiting steps

**Commit SHA**: the commit that adds this entry
**Date**: 2026-12-24
**Agent**: Claude (lead)
**Task ID**: RIDE-008
**Changes Made**: With the test program, two offers made in quick succession could go out in the wrong order, because each waiting step looked for itself whether it was its turn. The offer the person made last could then arrive first. Waiting steps now go in the order they were made (`myTurn` in `app/src/adapters/town/engine.ts`).
**Test Results**: A CI run on Windows showed it (51649742029). A new test with uneven waits fails with the old code and passes with the new one. The pull request names the CI jobs.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: None new.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-009, a tap on "Skip ahead" that showed nothing

**Commit SHA**: the commit with this entry
**Date**: 2026-12-24
**Agent**: Claude (Core Engineer for the app)
**Task ID**: RIDE-009
**Changes Made**: (1) After a neighbor had voted, a tap on "Skip ahead" could change nothing on the page. This came with the field `phoneMustSend` from the review: it changes when this phone has opened its own vote, the skip took that for news, and the page of the case does not show it. The skip no longer looks at it. It stopped a journey in both CI runs on 30d1f65. (2) The journey "neighbors decide and the money adds up" did not know the receipt of a ride that two groups could not decide. The app was right.
**Test Results**: A new test forces (1): it failed 5 of 5 times before and passed 5 of 5 after. The three tests of `groups.test.ts` passed 30 of 30 times without an exception. App alone 839, connected 352. Town journeys: 48 of 48 with four different dice.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: (2) needs two groups that fail, which is rare. The new check was written from the picture of the failure and may not have run since.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-009, closing a town while answers are on their way

**Commit SHA**: the commit with this entry
**Date**: 2026-12-24
**Agent**: Claude (Simulator Engineer for the town)
**Task ID**: RIDE-009
**Changes Made**: Closes the open point of the entry below. When a town was closed, the last answers of its chain program could be read after all calls to it had ended, and `town/src/chain.ts` threw an exception that nothing caught. Such an answer is now dropped. The calls had already been told that the town is closed.
**Test Results**: A new test closes five towns while 40 answers each are on their way. It fails without the change. The small program that showed the fault 200 of 200 times now shows it 0 of 200 times. Town: 165 tests. App: 839 tests, and three rounds of 351 against one running town, without an uncaught exception.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: None. By reading the code, one such exception would have ended the service with everybody's town. That was not tried.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-009, a test that expected too many votes

**Commit SHA**: the commit with this entry
**Date**: 2026-12-24
**Agent**: Claude (Core Engineer for the app)
**Task ID**: RIDE-009
**Changes Made**: The test "another group decides" expected four votes of the second group and once got three in CI. The town was right. Nobody may hold more than two seats at once, and the prepared problems use the same people, so a second group can have three or four seats instead of five, or not come about. The test now reads from the chain how many seats were given, and expects exactly the votes that follow. If nobody can decide, the round ends once fewer than three votes can still count.
**Test Results**: Recorded for 160 people: 1,292 second groups with seats, 1,176 with five, 70 with four, 46 with three. In the 160 cases the test looks at, no sealed vote was missing. The one with three seats showed the result from CI. With at most three yeses forced, the old test failed the same way and the new one passes. The new one fails if a sealed vote is not opened. 30 repeats: both tests passed each time, but 2 of the 30 runs also reported an exception from the town (next point).
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: If a town is closed while answers of its chain program are on their way, `town/src/chain.ts` throws, and nothing catches it. Reproduced 200 of 200 times in a small program. Open with this commit; it is with the Simulator Engineer.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-009, after review

**Commit SHA**: the commit with this entry
**Date**: 2026-12-24
**Agent**: Claude (Core Engineer for the app, Simulator Engineer for the town)
**Task ID**: RIDE-009
**Changes Made**: The review of pull request 58 found that money, draw and privacy hold, and named eight points; one is in the RIDE-008 entry below. (1) Medium: the town says once that the driver gave in, and then the truth again. The phone deleted the vote and showed a false result. Now a case may not change its past, a settled case is read again until the time for opening votes is over, and the vote stays on the phone until then. (2) Medium: one lie was enough to get a vote early. The phone no longer opens because all seem to have sealed, only when the town says that the time for sealing is over; a panel that claims to be drawn before its time is refused; and if the program says "too early", the app says that something is wrong and sends nothing more for good. A false clock is still enough to see one vote. A check against the phone's own clock is now a condition in `docs/rides/TOWN.md` for any network with more than one real person. (3) The page says who checks the random number: the test program, not this phone. (4) "No other neighbors could be drawn" after a first group. (5) An answer also does not count if the person was signed out; the page says so, and the question before signing out names an answer that still waits. (6) The town reads at most 2000 characters of a drand answer. (7) If the two agree or one gives in while neighbors vote, the neighbor reads that, not "a fixed rule". Opening later uncovered a fault in the town: a skip could pass over the time to open, in particular when the others had already ended the round. It stops there now.
**Test Results**: App: 839 tests, and 53 more against the running town. Town: 153. Of the new rules 19 were taken out one at a time, and a test failed each time. The test of the vote that had looked lost and the shaky "settles when the rider gives in" passed 30 of 30 times under load. Journeys: 48 of 48 with the town, with each of two dice, 46 of 46 in plain practice.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: A town with a false clock, or an account that hides that a draw came late, can still see one vote too early. Once the app says that a town asked too early, only a new town helps. The played people never give in while neighbors vote, so that page was tested with a changed record. The entries below still hold.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-009, a vote that looked lost

**Commit SHA**: 8f29e55
**Date**: 2026-12-24
**Agent**: Claude (Core Engineer for the app)
**Task ID**: RIDE-009
**Changes Made**: A CI run ended with a neighbor's answer missing among the counted votes, while the page said nothing. The case was made to happen on the real programs with the same numbers: the vote was sealed and opened in time, but too few in that group gave an amount, and a second group decided. The page then showed the answers of the second group as if this person had been one of them. Now `ReviewCase.seat` has the value `group_undecided` and the page says so, in English and Spanish. The app also stops if the chain shows another vote for this person than the one they gave.
**Test Results**: App: 821 tests, and 50 more against the running town. Two of these force the case with a town whose neighbors are told what to answer; both fail without the fix. The live test that had failed passed 40 of 40 times under load. Beside it, 1,366 neighbors were counted: all 943 with a seat had their vote opened on the chain, and in 11 cases (1.2%) their group could not decide. Journeys: 48 of 48 with the town, 46 of 46 in plain practice.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: The CI run kept no accounts, so its cause is concluded from the code and from the repeated case. Until 8f29e55 three CI runs failed: two tests and one journey did not allow for these outcomes, and one journey looked twice at a page that can go on at any moment. The entry below still holds.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-009

**Commit SHA**: dc93839
**Date**: 2026-12-24
**Agent**: Claude (Core Engineer for the app, Simulator Engineer for the town)
**Task ID**: RIDE-009
**Changes Made**: Milestones 3 and 4 of `docs/rides/TOWN.md`, on one computer with test dollars. A problem the two do not settle goes to neighbors: the real `jury` program draws ten, gives out up to five seats, takes sealed votes, opens them, and the middle answer divides the fare; a second draw and the 7-day rule follow if they cannot decide. The person can be a neighbor: one tap to answer, the phone does the rest. The app repeats every draw itself and signs nothing if other people sit there. The vote and its salt stay on the phone until the program lets votes be opened. The pages say that this draw could have been looked up in advance and that we play the neighbors.
**Test Results**: App: 818 tests, and 48 more against the running town. Town: 145. Journeys: 47 of 47 with the town, with each of four dice, and 46 of 46 in plain practice. 54 rules of the app's neighbor code were removed one at a time: 52 removals make a test fail; the other two have something behind them, and the pull request names them. One live test failed once in the last runs: it waited 15 seconds for an answer that a quiet town holds for 20. The test was changed, not the app.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: The town's clock runs 60 days in the past. The app does not check drand's signature (the program does), and it cannot check what a neighbor reads. A town that lies about the clock or the account could get a vote opened too early. Eight journeys cannot run with the town. No outside person has audited the programs.


## 2026-12-24 — RIDE-008, two tabs and the speed

**Commit SHA**: 9d9f6d7 and the commit with this entry
**Date**: 2026-12-24
**Agent**: Claude (Core Engineer for the app, Simulator Engineer for the town)
**Task ID**: RIDE-008
**Changes Made**: Two faults from the review of RIDE-009. (1) Low: a second tab opened at the moment of a booking had read the ride before the decision to book it was saved. It then saved more often, its state won, and the booking ended with "We do not know yet if this arrived". Now a decision that only the older of two states has is kept, and each ride notes when its last decision was over, so that a finished one does not come back. (2) Low: two quick choices of the speed could overtake each other on their way to the town, and the first one stayed. They now go one after the other.
**Test Results**: App: 777 tests, and 24 more against the running town. The two tabs were opened at 60 different moments: before the fix 6 to 9 of 60 bookings failed, after it none of 180. Each of the new rules was taken out once, and a test failed each time.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: The entries below still hold.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-008, after the second check

**Commit SHA**: e34ebbe
**Date**: 2026-12-24
**Agent**: Claude (Core Engineer for the app, Simulator Engineer for the town)
**Task ID**: RIDE-008
**Changes Made**: A second check at f6a77af found that the fixes below hold, and five more faults. All are fixed. (1) High: with two tabs, "Begin again" after the town was started again brought the old town's ride back, and nothing could be booked. (2) Medium: "Begin again" forgot everything at once; if the old town answered after all, a second fare could be paid. Nothing is forgotten now before a town with another number has answered. (3) Medium: a tap on "Skip ahead" could pass over the ten minutes at the pickup, so that the driver left. The tap now names what the page showed, the town refuses if that is over, and it waits for the rider's phone to read out the digits. (4) Low: a clock set back blocked bookings, and an old decision was still sent. After three minutes nothing more is signed or sent for a decision. (5) Low: missing money was not noticed with more than 9 rides under way, and empty answers gave a raw error or the wrong notice.
**Test Results**: App: 773 tests, and 24 more against the running town. Town: 89. Journeys: 38 of 38 with the town in both CI runs, 46 of 46 in plain practice. CI green on push and pull request at e34ebbe. 87 rules of the app were removed one at a time (on aa535a4): 81 removals make a test fail; the other six have something behind them that catches the same, and the pull request names them. Several CI runs before e34ebbe failed: two tests asked the fake town by a wrong number, three waited for a step that the ride had already passed, and one was the fault in (3).
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: A clock on the wall that is set forward by more than three minutes while a booking is under way ends the wait for it early; the booking is still looked for on the chain. The entries below still hold.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-008, after review

**Commit SHA**: f6a77af
**Date**: 2026-12-24
**Agent**: Claude (Core Engineer for the app, Simulator Engineer for the town)
**Task ID**: RIDE-008
**Changes Made**: An independent review found that the app never signed a wrong fare, driver, terms, program or network, and faults on both sides. The 8 on the app side (2 high, 4 medium, 2 low) are fixed: (1) A booking that was sent is not forgotten on the town's word. Until it is seen on the chain, or can no longer arrive, no second one goes out. Before that, two fares could be held with only one ride in sight. (2) Nothing is signed or sent while something the town said is known to be wrong. (3) An older answer cannot move a ride back. The first fix for this left a gap while an answer was being checked; our own tests with a lying town found it. (4) Every division of a fare must follow from how the ride ended, and missing money is reported. (5) Damage to one person's saved part stays there, and Start over removes every part. (6) What the town says about drivers and news is checked before it is saved. (7) A full town says so in plain words. Found on the way: a tap on "Skip ahead" could be lost while the app was still sending or finishing the skip before, and a quick next step was refused with "We do not know yet if this arrived" although nothing had been sent. It waits for the step before now.
**Test Results**: App: 747 tests, and 22 more against the running town. Town: 78 on Windows, one more on Linux. Journeys with the town on f6a77af: 38 of 38 with dice 904230 and 42, and in CI; plain practice 46 of 46. Earlier CI runs of this branch failed. Some of these failures were journeys that tapped or read too early, others were the two faults of the app named under "found on the way". 59 rules of the app were removed one at a time: 56 removals make a test fail. The other three have a second lock behind them and are not tested alone: the check that the wallet's key is still this person's (a changed key also ends the session), the check that an answer belongs to who is signed in now (the comparison with what was known before stops it too), and the rule that of two tabs signing in the same instant the first one counts (both would book the same ride address, and the program takes it once). CI green on push and pull request at f6a77af.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: If the town refuses a booking without saying so on the chain, the person can book again only after up to three minutes. The rest of the entry below still holds.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-008

**Commit SHA**: 15badb5
**Date**: 2026-12-24
**Agent**: Claude (Core Engineer for the app, Simulator Engineer for the town)
**Task ID**: RIDE-008
**Changes Made**: On one computer the app can run a ride against the real `rides` and `jury` programs, with test dollars: paid in full, cancelled, problems, offers, giving in, and the 7-day rule. `town/` runs the programs in LiteSVM and plays the other people. The app builds and signs every message itself, checks the town's answers, and saves what it is about to send. Plain practice stays the default; a row under Me changes between the two, and nothing moves between them. Also in plain practice: an offer that arrives while somebody is asked "Drop this problem?" no longer makes the question vanish.
**Test Results**: 613 app tests, 22 more against the running town, 64 town tests. Browser journeys: 38 of 38 with the town, 46 of 46 in plain practice, five browser checks. After each connected journey, My money is compared with the token accounts, without code of the app. 13 journeys cannot run with the town yet; `app/e2e/lib/notYet.mjs` names them with the reason.
**Deployment Status Update**: None. Nothing deployed or merged. The town listens on this computer only.
**Issues / Blockers**: No neighbors are drawn with the town yet. A safety report is held by the app only; the program does not know of it. LiteSVM is not a validator. Not tried on a real phone, with a screen reader or by a native Spanish speaker.
**Grok Feedback / Questions**: For the owner (`docs/rides/TOWN.md` §7): should a safety report also stop the fare in the program?

## 2026-12-24 — RIDE-007

**Commit SHA**: d36f352
**Date**: 2026-12-24
**Agent**: Claude (Account Engineer, reviewed by a separate agent)
**Task ID**: RIDE-007
**Changes Made**: Signing in by phone or email with a code, a stand-in wallet with a throwaway test key, and one balance of practice money ("My money"). No message is sent; the page shows the code. A review found no lost or doubled money and nothing leaking between two people on one phone; its 2 medium and 7 low findings are fixed. Damage to one person's saved data no longer touches the others.
**Test Results**: At d36f352: 533 app tests, 43 browser journeys, five browser checks, CI green. 21 rules were removed one at a time and every removal made a test fail.
**Deployment Status Update**: None. Nothing deployed or merged. No account with a wallet provider was opened.
**Issues / Blockers**: Signing in proves nothing yet, and rides, money and the test key can be read by anyone who can open the browser's storage. A real provider must limit codes and tries per contact. Somebody whose saved part was damaged starts new without being told why. Not tried on a real phone, with a screen reader or by a native Spanish speaker.
**Grok Feedback / Questions**: None new.

## 2026-12-23 — RIDE-006

**Commit SHA**: b55417c
**Date**: 2026-12-23
**Agent**: Claude (Core Engineer)
**Task ID**: RIDE-006
**Changes Made**: The practice app's panel follows the same rules as the jury program. `core/src/draw.ts` and `panel.ts` make the same draw and are checked against `core/rules/draw-vectors.json`. The first panel is drawn 25 hours after the report, the second one 92 hours after it. If neither decides, or a list has fewer than 20 people, a fixed rule settles the ride 7 days after the report; the price page says so before booking. Being on a list takes a checked identity, 30 days and 5 rides. The limit of four in 30 days counts only unsettled problems. Removed, because the program cannot check them: three different ride partners, and no recent ride with either side. Sentences in English and Spanish, FEATURES and SPEC follow.
**Test Results**: 546 core tests with full coverage, 445 app tests, 35 ride-core tests, 30 browser journeys. The pull request names the CI jobs.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: The app still simulates the panel on the device, with random numbers of its own, and does not call the program. What still differs is listed in the pull request. Nothing checks whether a neighbor knows one of the two people.
**Grok Feedback / Questions**: None new.

## 2026-12-24 — RIDE-005, after review

**Commit SHA**: 2e543a0e2853da7e979d2681ce2578c4f87c0262
**Date**: 2026-12-24
**Agent**: Claude (Lead Smart Contract Engineer)
**Task ID**: RIDE-005
**Changes Made**: The review found no way past the code. (1) **The take-over table was a lower bound.** With disputes staged to keep honest reviewers busy, two dishonest signers can decide most disputes of rides booked from day 10 on, not day 24: on lists of 20 + 20 with a fifth of the lists and 16 staged disputes, about 68%. `take_over.rs` repeats that in CI; `jury.md`, the audit scope, the key guide and the decision log are corrected. (2) The documents say that a multisig or a durable nonce can hold an approval back for later. (3) `submit_pool` emits `PoolSubmitted`, so that everybody can see lists before the approver signs. (4) A study of what could be done about staged disputes, `docs/architecture/staged-disputes.md`. None of it is built.
**Test Results**: 226 Anchor, 85 Rust, 12 + 4 SDK tests on a validator, 154 SDK unit tests. The new event was removed once, and each of its fields was made wrong once; the SDK integration test noticed all six.
**Deployment Status Update**: None. Nothing deployed or merged.
**Issues / Blockers**: Staged disputes stay possible.
**Grok Feedback / Questions**: For the owner: whether a reviewer may hold six claims at once instead of two. That is the recommendation of the study; a limit on open disputes is not, because new keys are free.

## 2026-12-23 — RIDE-005

**Commit SHA**: 2e5f745e6a92b97b8527646f0c3df3ad730068c8
**Date**: 2026-12-23
**Agent**: Claude (Lead Smart Contract Engineer)
**Task ID**: RIDE-005
**Changes Made**: Three protections for the lists of reviewers, approved by the owner. **Whoever fills the lists still decides; operator and approver together can still take over.** (1) At most one posting in 7 days, and at most a tenth of each list added and a tenth removed, against the lists posted right before. (2) Lists take effect only when an approver, who is never operator or admin, signs the hash of exactly their content. Only the current approver can hand over the role; there is no override, so a lost key freezes the lists. (3) The hash of the statement of who may be a reviewer is stored with the lists; the program cannot check the people. Also: `draw_panel` refuses a draw before its time by the chain's own clock, which a trial on a local chain with a wrong clock showed to be missing.
**Test Results**: 226 Anchor, 83 Rust, 12 + 4 SDK tests on a validator, 154 SDK unit, 7 for the frame check, 50 deploy-script and 2 ops tests; the pull request names the CI jobs. 126 rules and event fields were removed or changed one at a time in CI. Two were missed at first (lists closing oldest first, 19 riders); their tests were repaired, and both are noticed now. Twice a test failed only because of the order of random keys. The jury and list tests now use the same keys in every run, and passed with 25 other sets of keys.
**Deployment Status Update**: None. Nothing deployed or merged, no keys created. `rides` and `jury` stay refused on every cluster but a local validator until the owner decides otherwise.
**Issues / Blockers**: A take-over is faster than the seven weeks named in the decision: most disputes about rides booked from day 24 on, half of the lists from day 31 (`docs/architecture/jury.md` §1). The first lists have no limit. No outside review.
**Grok Feedback / Questions**: For the owner (`docs/architecture/jury.md` §9): who the approver is, best several people behind one address; whether a tenth a week is slow enough; who is on the first lists.

## 2026-12-23 — RIDE-004, fixes after review

**Commit SHA**: f1697afa63634d08f1ee43eee569af13ff26adde
**Date**: 2026-12-23
**Agent**: Claude (Lead Smart Contract Engineer)
**Task ID**: RIDE-004
**Changes Made**: An operator who fills the lists still decides; nothing here changes that. (1) A reviewer's claim can be released by anyone as soon as its dispute has ended, also after a seat or a vote. Before, a rider and driver could block most real panels with staged disputes they had already conceded, for days, or for the rest of the month with more of them. While staged disputes are open the attack still works: 16 of them block about 98% of real panels on lists of 20 + 20 (`docs/architecture/jury.md` §7). (2) The admin and the operator are no longer passed over in the draw, so that a change of role cannot alter it; they still cannot claim or vote. (3) Both beacons come an hour after offers and votes have closed, in case Solana's clock is behind real time. (4) `contracts/check-frames.py` finds more cases, refuses a listing it does not understand, and has tests, among them the crashed `draw_panel`.
**Test Results**: 203 Anchor, 74 Rust, 12 + 4 SDK tests on a validator, 147 SDK unit, 7 for the frame check, 50 deploy-script and 2 ops tests; the pull request names the CI jobs. 79 rules and event fields were removed or changed one at a time in CI, on this code; every one was noticed.
**Deployment Status Update**: None. Nothing deployed or merged. `rides` and `jury` stay refused on every cluster but a local validator.
**Issues / Blockers**: As in the entry below. The four seats in 30 days of `ride-rules.json` no longer limit how many disputes somebody decides in a month.
**Grok Feedback / Questions**: New for the owner (`docs/architecture/jury.md` §9): a limit on open disputes per person, which would change the rules of `rides`, and whether finished disputes should count towards a month after all.

## 2026-12-23 — RIDE-004

**Commit SHA**: bf076ae9fd1c5e23c36f66f8d90d450879b142d5
**Date**: 2026-12-23
**Agent**: Claude (Lead Smart Contract Engineer)
**Task ID**: RIDE-004
**Changes Made**: Random draw for ride panels. **An operator who fills the lists still decides**; the draw only stops anyone from picking who sits on one given ride. The operator posts one list of riders and one of drivers, 20 or more each; they serve rides booked 72 hours later. A drand beacon fixed by the time of the dispute invites ten people, five get the seats in the order drawn, and one redraw is possible. The jury program checks drand's signature itself (`contracts/drand`). `open_panel` and `redraw_panel` are gone. SDK support, with which anyone can repeat a draw.
**Test Results**: 197 Anchor, 74 Rust, 12 + 4 SDK tests on a validator, 147 SDK unit, 50 deploy-script and 2 ops tests; the pull request names the CI jobs. 67 rules and event fields were removed or changed one at a time in CI. 64 were noticed; the other three have tests now, checked the same way outside CI.
**Deployment Status Update**: None. Nothing deployed, no keys created, not merged. `rides` and `jury` stay refused on every cluster but a local validator. Branch `feature/RIDE-004-draw`.
**Issues / Blockers**: The signature check has had no outside review and needs one before real money. The check of who may be a reviewer is missing. The first version of `draw_panel` crashed on-chain because a call overwrote its own stack variables, which the build does not report; `contracts/check-frames.py` now looks for that in CI. The app still simulates the panel and draws in another way.
**Grok Feedback / Questions**: Open for the owner (`docs/architecture/jury.md` §9): how fast lists may change, a second signer, who may be a reviewer, the fallback when no panel was possible, reviewer pay.

## 2026-12-23 — RIDE-003

**Commit SHA**: f553f0667a011f660085e37f608c9261e00fbea1
**Date**: 2026-12-23
**Agent**: Claude (Lead Smart Contract Engineer)
**Task ID**: RIDE-003
**Changes Made**: Draft `jury` program. **Its operator picks the five reviewers, so a dishonest operator decides the refund.** There is no random draw, no check of who may be a reviewer, no alternates and no pay. Five sealed votes divide the fare of a disputed ride; `rides` accepts a verdict from this program only. SDK support and IDL. `rides` and `jury` are refused on every cluster but a local validator, and the ID check asks for the draw and the eligibility check before either may leave. New page `docs/architecture/jury.md`.
**Test Results**: 177 Anchor, 48 Rust, 11 SDK integration, 125 SDK unit, 50 deploy-script and 2 ops tests; the pull request names the CI jobs. 22 rules and event fields of the jury program were changed one at a time in CI; the tests noticed every one.
**Deployment Status Update**: None. Nothing deployed, no keys created, not merged. Program IDs are placeholders. Branch `feature/RIDE-003-jury`.
**After review**: The operator changes in two steps and the new one signs; before, the admin could silence a seated reviewer by naming them. Every panel event names its dispute (`disputed_at`). The deploy script accepts exact program names only (`./jury` passed before). The check for the two safeguards wants a test suite of that name. New tests for the rules that had none, and one file of sealed-vote examples for both the program and the SDK.
**Issues / Blockers**: The random draw waits for the owner's decision on its design (`contracts/programs/jury/src/seats.rs`); the eligibility check is missing too. No outside audit. `scripts/ops` does not cover the jury yet.
**Grok Feedback / Questions**: None open; the limits are in `docs/decisions/DECISIONS.md` (2026-12-23).

## 2026-12-23 — RIDE-001

**Commit SHA**: 00e7e8247e5dc8c5751b11bb0f494ce93532045f
**Date**: 2026-12-23
**Agent**: Claude (project lead, with product, protocol, governance, risk, delivery, design, engineering, test and review roles)
**Task ID**: RIDE-001 (with RIDE-000 and RIDE-002)
**Changes Made**: New direction: rides at one fixed price, with fare disputes decided by users. New `core/` (ride rules) and `app/` (web, Android and iOS app in practice mode, English and Spanish). RIDE-000 repairs what broke when #40 to #47 were combined, plus nine backend faults. RIDE-002 adds the `rides` program. One entry covers the branch; the commits carry the detail.
**Test Results**: See the pull request for the CI run of the final commit. Reviewed separately for contract security, code, accessibility and usability; findings were fixed or are listed in `docs/rides/FEATURES.md` and `docs/security/audit-scope.md`.
**Deployment Status Update**: None. Nothing deployed, no keys created. Branch `feature/RIDE-001-integration`.
**Issues / Blockers**: No on-chain neighbor panel until the owner signs. No outside audit. Not tried on real phones, with real screen readers, or by older people. The Spanish has not been read by a native speaker.
**Grok Feedback / Questions**:
1. May a small on-chain panel program be added as a draft? It departs from D1, D2 and D8 in `docs/dispute/jury-spec.md` §13.
2. Merge order proposed: RIDE-000, RIDE-002, RIDE-001. After that #40 to #47 can be closed.

## 2026-12-13 — REVIEW-2026-12-13

**Commit SHA**: ad54ad6f4fd38489c847f925f4ed8999940966ff
**Date**: 2026-12-13
**Agent**: Claude (Project Manager / doc owner)
**Task ID**: REVIEW-2026-12-13 (docs: DOCS-005)
**Changes Made**: Full project review of `main` @ `5249bb4` and plan revision. Added `docs/review/2026-12-13-review.md` (ranked findings, file:line, PR mapping) and `docs/ROADMAP.md` (canonical phases 0–9 with exit criteria and open owner decisions; audits + multisig moved before any real-funds pilot; jury is the dispute target, mediator the interim). Logged five owner rulings in `docs/decisions/DECISIONS.md`. Rewrote `docs/status/PROJECT_STATUS.md` (milestone checklist replaces "~35%"). No-token banners on spec/tokenomics docs; yield/profit claims removed from Quick Start and Investor One-Pager; fee-conflict table in `docs/alternatives/no-token-spec.md`. Stale-doc fixes (README, ISSUES.md, docs index, `docs/claude.md`, v2-architecture, dispute summary, LV backlog).
**Test Results**: N/A (doc-only commit). Review findings: CI red on `main` since 2026-07-05; contract tests never executed; mobile 177 vitest pass locally.
**Deployment Status Update**: None. Branches: `feature/DOCS-005-plan-revision` (this), `feature/CI-002-green`, `feature/CONTRACT-004-security-fixes`, `feature/MOBILE-007-safety-ci-fixes`.
**Issues / Blockers**: CI red blocks every merge until CI-002 lands. LEGAL-001 deferred ~6.5 months; blocks phase 8 and the timeline restart. Finding-to-PR mapping in the review must be checked against each PR's diff.
**Grok Feedback / Questions**:
1. Fee level and recipient for the no-token pilot.
2. Pay/restaurant model: escrow covers delivery fee + tip only, or goods too with grocery reimbursement.
3. Pilot jurisdiction and legal budget (lifts LEGAL-001).
4. Who is mediator; multisig signers for admin, upgrade, treasury.
5. Off-chain stack (Supabase vs alternatives) and evidence storage.
6. Jury parameters: size, juror eligibility, randomness source, vote curve.

## 2026-07-05 — AUDIT-002

**Branch**: `feature/AUDIT-002-recommendations` (off `feature/AUDIT-001-bugfixes`)
**Agent**: Audit remediation (Claude)
**Task ID**: AUDIT-002
**Commits**: `8c3253e` contracts · `1f5474b` contract tests · `7e29e2a` mobile · `9adf99d` docs/dead-code
**Changes Made**: Implemented the remaining "not fixed" items from Fable's audit.
- **C-3 (build)**: `contracts/Cargo.toml` → `[workspace]`; per-program `Cargo.toml` (`crate-type=["cdylib","lib"]`, `idl-build` features); all 5 programs registered in `Anchor.toml` with unique placeholder IDs; unique per-program `declare_id!` (was the shared System-Program key); added `contracts/package.json` + `tsconfig.json`.
- **C-2 (assistant binding)**: `init_escrow` now records `expected_assistant` (the marketplace lister the customer chose) + `listing_id`; `accept_listing` binds only that key. Chose customer-approval binding over a live marketplace-listing CPI to avoid coupling the escrow to the marketplace's account lifecycle (marketplace now *closes* listings on terminal transitions — see rent-leak fix). Both are audit-sanctioned links; this one is self-contained and does not risk the C-3 build.
- **M-2 (dispute exit)**: arbiter-gated `resolve_dispute(refund_customer)` exits `Disputed` → `Refunded` (customer) or `Completed` (assistant). `EscrowState::Refunded` is now actually assigned. Added `arbiter` to the escrow, set at init.
- **WORK_TIMEOUT_SECS**: `reclaim_expired` refunds the customer if the assistant never delivers within the timeout of `accepted_at`.
- **Marketplace rent leaks**: close fee-vault + listing PDA on Accepted/Cancelled/Expired (rent → lister); forfeited fees swept to a `FEE_TREASURY` placeholder on Expire.
- **C-4 (dispute program)**: rewrote the non-compiling sketch into a complete arbiter-resolved bond escrow; deferred the jury design to `programs/dispute/PLANNED.md`.
- **Registry**: fleshed the empty no-op (no `declare_id!`) into a minimal assistant-profile registry so the workspace builds.
- **Mobile ESLint**: `mobile/.eslintrc.js` (extends expo + ts); `npm run lint`/`typecheck`/177-test vitest all pass.
- **Docs/dead-code**: consolidated on `docs/` (moved `documents/` → `docs/spec/`, folded root `sprint-0/` into `docs/sprint-0/`, removed root duplicate PROJECT_STATUS/Decisions + stale stubs); removed `web/` (+ `ci-web.yml`) and root `tests/`.

**Test Results**: mobile `vitest` 177/177 + `tsc`/`eslint` clean. Contracts NOT compiled locally (no Rust/Anchor toolchain in env) — the workspace/build wiring and all Rust changes need an `anchor build` + `anchor test` pass on a toolchain host to confirm.
**Deployment Status Update**: feature branch only; do NOT merge — Fable reviews. Placeholder program IDs + `FEE_TREASURY` must be replaced (`anchor keys sync`) before any devnet.
**Issues / Blockers**: (1) Contract build unverified in this env — needs toolchain CI. (2) No `contracts/` lockfile committed (offline; generate on a networked host). (3) Slashing still halted (ADV-F-005); dispute jury path intentionally unshipped.
**Grok Feedback / Questions**:
1. C-2 binding is customer-approval based (`expected_assistant`) rather than a marketplace CPI — confirm this satisfies the fund-safety intent, or request the cross-program `Listing` check as a hardening follow-up.
2. `arbiter` is a per-escrow pubkey set by the customer at init — confirm whether a protocol-level arbiter registry is preferred before mainnet.
3. `FEE_TREASURY` and all 5 program IDs are deterministic placeholders — Ops must supply the real keys.

## 2026-07-05 — AUDIT-001

**Branch**: `feature/AUDIT-001-bugfixes`
**Agent**: Full-project audit (Claude)
**Task ID**: AUDIT-001
**Changes Made**: Comprehensive audit + bug fixes across mobile + contracts.
- **vitest.config.ts**: fixed Windows mock resolution (`URL.pathname` → `fileURLToPath`); this alone unblocked 5 test files / ~51 tests that could not load because the home path contains a space (percent-encoded).
- **events.ts** `attendanceFactor`: corrected constants (`-0.1 + 0.2·log10`) to match the documented curve; the old form saturated to 1.0 at ~46k attendance, breaking multi-event stacking (and one test). Added `NaN` guard.
- **format.ts** `timeAgo`: fixed "0 years ago" gap for days 360–364 (derive years from months).
- **night-mode.ts**: night detection now keyed to `America/Los_Angeles` (was device-local `getHours()` — wrong for the Tourist-Mode traveler population and TZ-spoofable). Added `hourInZone`/`LAS_VEGAS_TZ`.
- **safety-background.ts**: wrapped the background task body in try/catch, return a `SafetyTaskResult`, and `clear` now `deleteItemAsync` (was writing `''`).
- **secure-store.ts**: `saveEmergencyContacts` now validates on write (was read-only → silent contact loss in a safety feature).
- **useUserLocation.ts**: added mounted/request-generation guards (no setState-after-unmount, no watcher leak) and stopped downgrading a granted state to `denied` when only `startWatch` fails.
- **escrow/lib.rs (CRITICAL C-1)**: pinned `assistant_usdc` payout destination via `token::authority = escrow.assistant` in `AcceptDelivery` + `FinalizeOptimistic`. Previously any cranker could redirect optimistically-released USDC to their own ATA.
- **marketplace/lib.rs (M-4)**: pinned `lister_usdc` fee-refund destination via `token::authority = listing.lister` in `AcceptListing`.
- Rewrote tautological tests (e2e cap/geo) into real assertions; added regression tests; fixed repo-wide mobile `tsc` errors (untyped `useState`/props, unused imports, supabase generic).

**Test Results**: mobile `vitest` 177/177 pass; `tsc --noEmit` clean. Contracts NOT compiled locally (no Rust/Anchor toolchain in env) — C-1/M-4 are constraint-only edits that must be CI-verified.
**Deployment Status Update**: feature branch only; no deploy. Contract changes require human review + `anchor test` before any devnet.
**Issues / Blockers**: Contract workspace still does not build (no per-program `Cargo.toml`, programs unregistered in `Anchor.toml`, placeholder `declare_id!`); dispute program is a non-compiling stub; `ci-contracts.yml` is unguarded and will fail on every push; no lockfiles committed so mobile/sdk CI + dependency audits silently no-op; `mobile` has no ESLint config so `npm run lint` errors out.
**Grok Feedback / Questions**:
1. Dispute state is a terminal black hole in escrow — `Disputed` has no exit instruction, so disputed funds are unrecoverable. Needs a `resolve_dispute` (arbiter/CPI-gated) before mainnet.
2. `WORK_TIMEOUT_SECS` is declared but unused — an assistant who accepts and never delivers locks customer funds. Confirm intended auto-refund path.
3. `attendanceFactor` is a demand-tuning constant — corrected to match its documented curve, but Tokenomics should ratify against real volume.

---

## Sprint 0 — Foundation + Legal (Session 1)

**Outcome**: 14 feature branches opened, **13 merged**, **1 closed as superseded** (PR #1 CLEANUP-001 — the user kept `docs/claude.md` as the canonical location instead of moving it to root).

| PR | Task | Squash SHA |
|---:|---|---|
| #1 | CLEANUP-001 — move docs/claude.md → CLAUDE.md | CLOSED (superseded) |
| #2 | DOCS-001 — documentation templates + docs/README.md index | `95f2987` |
| #3 | ADV-001 — first adversarial v2.1 architecture review (16 findings, 3 halts) | `fc6ae8a` |
| #4 | ADV-001-v2 — deep-dive companion (10 attack scenarios, dispute landscape, timeline analysis, mobile risks, 11 ADV-D items) | `f921869` |
| #5 | SEC-001 — initial STRIDE threat model (12 assets, 9 components, 10 cross-cutting threats, 15-item mitigation backlog) | `7e0893b` |
| #6 | COMPLIANCE-001 — milestone-gated Compliance Gate checklist (10 sections, sign-off block) | `5e7caa1` |
| #7 | LEGAL-003 — full No-Token Alternative parallel-track spec | `e924b92` |
| #8 | CONTRACT-001 — CI workflows (mobile/web/sdk) + security scan + repo hygiene | `55c0210` |
| #9 | MOBILE-001 — Expo Router tabs, sign-in modal, order/[id], create-listing, components/types/lib | `f647c80` |
| #10 | CONTRACT-002 — escrow state-machine spec + Anchor program (init/fund/accept/deliver/finalize/dispute/cancel) | `f7745ba` |
| #11 | CONTRACT-003 — marketplace listings + collateral deposit/withdraw; **slashing spec draft, slash() halted** | `43224a4` |
| #12 | TEST-001 — Anchor TS tests for escrow/marketplace/collateral + halted-slash regression | `2553f11` |
| #13 | DEFER-LEGAL-001 — log PM directive deferring legal outreach | `f98cc61` |
| #14 | STATUS-001 — PROJECT_STATUS + v2-architecture + docs/sprint-0/README.md index | `b9587ca` |

Recovery: `19e597d` restored 11 grok_feedback.md entries lost during the original squash-merge sync (root cause documented in DOCS-003).

---

## Sprint 1 — Las Vegas pilot features (Session 2)

**Outcome**: 11 PRs merged. ~86 new vitest cases. 5 new mobile services, 4 new UI components, 1 new hook, full Tourist Mode + Safety flows.

| PR | Task | Squash SHA |
|---:|---|---|
| #15 | LV-001 — expand event-based matching scoring (distance/time/attendance/category factors, stacking, `computeMatchScore`) | `0b037c9` |
| #16 | LV-002 — Strip & Downtown hot zones (6 polygons, `pointInPolygon`, `ZoneIndicator`, textual `HotZoneMap` placeholder) | `0823e11` |
| #17 | LV-004 — Tourist Mode onboarding modal (EN/ES/ZH, `isLikelyTourist` heuristic, 7 destinations, 9-row tipping guide) | `6858663` |
| #18 | LV-005 — Night-mode theme + safety screen + safety state machine (active → late → sos sticky) | `c3bb767` |
| #19 | MOBILE-002 — wire LV-001/002/005 into marketplace; surge pill on home; SafeAreaView + Android padding | `cee15e4` |
| #20 | DOCS-002 — refresh `docs/las-vegas-technical-specs.md`, `docs/las-vegas-backlog.md`, `docs/architecture/mobile-platform-risks.md` | `9a4de1a` |
| #21 | MOBILE-003 — `useUserLocation` hook unifying user coords; `permissionStatusFrom` pure helper | `4583a01` |
| #22 | MOBILE-004 — `AssistantMatching` service + `MatchingEngine` interface (`COMPOUND_SURGE_CAP` introduced) | `81d07a9` |
| #23 | MOBILE-005 — tipping calculator + `VenueTag` union + `destinationsByTag()` | `2b6d66d` |
| #24 | MOBILE-006 — "Tonight in Vegas" home card (night-only, 24-hour tag filter, null-render on empty) | `c63d5e0` |
| #25 | DOCS-003 — `docs/sprint-1-2026-05-25.md` session summary + cross-cutting decisions recap | `4f50eef` |

---

## Sprint 2 — Blocker resolution + dispute scaffolding (Session 3)

**Outcome**: 9 PRs merged. ~47 new vitest cases. All 4 PM-approved native dependencies wired in. Dispute program now compiles.

| PR | Task | Squash SHA |
|---:|---|---|
| #26 | PKG-001 — pin all mobile + sdk versions (Expo SDK 51 matrix, Privy 0.40.0, web3.js 1.95.3, the 4 approved deps); add tsconfig, vitest.config, 4 native-module mocks; app.json location + background-fetch + Google Maps key placeholders | `3367aec` |
| #27 | CAP-001 — `COMPOUND_SURGE_CAP` 3.5× → **2.8×** (PM-ratified); document category-weight rationale | `1629aad` |
| #28 | MAP-001 — real `react-native-maps` MapView in `HotZoneMap` with Polygons + Markers + user-location + zone highlight + textual web fallback | `43ea249` |
| #29 | LOC-001 — real `expo-location` in `useUserLocation` (permission flow + `watchPositionAsync` + denied/restricted DEMO fallback) | `30fa04c` |
| #30 | STORE-001 — `expo-secure-store` for TouristPrefs + EmergencyContacts (MAX 3); pure parsers + `isValidPhone` | `d382427` |
| #31 | SAFETY-001 — `expo-task-manager` background tick for safety state machine; SOS sticky; persistence | `c10ba71` |
| #32 | TEST-001b — 4 e2e integration tests across surge cap / venue tags / safety bg loop | `16cdcd4` |
| #33 | MANAGE-001 — `/safety-contacts` CRUD UI (Add/Delete with inline phone validation; MAX 3) | `75e9c14` |
| #34 | DISPUTE-001 — fix the user's dispute program scaffolding so `anchor build` compiles; aligned with main's 2e3661d API (7 instructions); `resolve_dispute` HALTED inline with `HaltReason::SlashHaltedAdvF005` | `11dc8b9` |

---

## PM Decisions Ratified

- **Pilot city**: Las Vegas (primary).
- **Timeline**: 14–20 months (was 12–18; revised per ADV-001-v2 §C).
- **COMPOUND_SURGE_CAP**: 2.8×.
- **Dependencies approved**: `expo-location`, `expo-secure-store`, `expo-task-manager`, `react-native-maps`.
- **Tipping range**: 0–15%.
- **Category weights**: festival 1.0 / sports 0.85 / nightlife 0.8 / concert 0.75 / conference 0.5 — rationale in `docs/las-vegas-technical-specs.md`.
- **LEGAL-001 deferred** for the autonomous-session window (knock-on: LEGAL-002 also pauses).

## Security Halts (still in force)

| ID | Workstream | Status today |
|---|---|---|
| ADV-F-005 | Collateral *slashing* | `collateral.slash()` returns `SlashHalted` unconditionally; `dispute.resolve_dispute()` emits `HaltReason::SlashHaltedAdvF005`. Deposit/withdraw mechanics work. |
| ADV-F-006 | Token launch / `$ASSIST` yield | No `$ASSIST` code path added in any session. |
| ADV-F-007 | Insurance pool implementation | No implementation. Spec exists (Compliance Gate §7). |

## Resolved Blockers (Sprint 2)

- ✅ Mobile `package.json` version placeholders pinned (PKG-001).
- ✅ `react-native-maps` integrated, no longer text-only (MAP-001).
- ✅ `expo-location` wired (LOC-001).
- ✅ `expo-secure-store` wired for prefs + emergency contacts (STORE-001).
- ✅ `expo-task-manager` background safety tick (SAFETY-001).
- ✅ Compound-surge cap settled at 2.8× with regression tests (CAP-001).
- ✅ Emergency contacts CRUD UI (MANAGE-001).
- ✅ Dispute program compiles (DISPUTE-001).

## Deferred (next session candidates)

| ID | Item | Gate |
|---|---|---|
| DISPUTE-002 | Switchboard VRF + 85th-percentile jury selection | Independent; ready to start. |
| DISPUTE-003 | Quadratic vote tally implementation | Independent; ready to start. |
| DISPUTE-004 | Real `resolve_dispute` body (winner determination + slash CPI + reputation update + ban) | Blocked on ADV-F-005 lift. |
| MAP-002 | Real Google Maps API keys in `app.json` | Mobile Lead injects; placeholders today. |
| RENDER-001 | `@testing-library/react-native` for render-side tests | Dep approval. |
| HUMAN-001 | `npm install` + emulator smoke test by a human Mobile Lead | Human action. |
| DISPUTE-005 | Anchor TS tests for dispute happy path | Pairs with DISPUTE-002/003. |

## Cumulative test count

- Anchor TS tests (Sprint 0 TEST-001): 18 (escrow) + 11 (marketplace) + 7 (collateral incl. halted-slash regression) ≈ 36
- Mobile vitest (Sprint 1): 86 new
- Mobile vitest (Sprint 2): 47 new
- **Total**: ~169 test cases authored across the three sprints.

## Architecture artifacts

- `docs/adversarial/v2.1-review.md` + `v2.1-review-deep-dive.md`
- `docs/security/threat-model.md`
- `docs/legal/COMPLIANCE_GATE.md`
- `docs/alternatives/no-token-spec.md`
- `docs/architecture/v2-architecture.md`
- `docs/architecture/escrow-state-machine.md`
- `docs/architecture/slashing-spec.md` (DRAFT; halted)
- `docs/architecture/mobile-platform-risks.md`
- `docs/dispute-resolution-system.md` (user-authored)
- `docs/dispute-simulations.md` (user-authored)
- `docs/dispute-gamification-risks.md` (user-authored)
- `docs/dispute-ui-spec.md` (user-authored)
- `docs/las-vegas-backlog.md`, `docs/las-vegas-technical-specs.md`
- `docs/sprint-0/README.md`, `docs/sprint-0/LEGAL-001.md`
- `docs/sprint-1-2026-05-25.md`

## Process notes

- All AI-authored work goes through feature branches → squash-merge via the GitHub API. No direct main pushes.
- `grok_feedback.md` accumulates per-commit entries above each session summary. Conflict resolution rule: keep all entries chronologically.
- PAT is sourced from `~/.git-credentials`; `gh` CLI is unauthenticated locally.
- The cache at `mobile/test-mocks/` lets vitest run without a native React-Native runtime.

---

## Template (per-commit entry)

```markdown
## YYYY-MM-DD — <TASK-ID>

**Commit SHA**: <full sha>
**Date**: YYYY-MM-DD
**Agent**: <role>
**Task ID**: <TASK-ID>
**Changes Made**: <summary>
**Test Results**: <pass/fail/n-a>
**Deployment Status Update**: <branch / none / env>
**Issues / Blockers**: <list or None>
**Grok Feedback / Questions**: <numbered>
```
