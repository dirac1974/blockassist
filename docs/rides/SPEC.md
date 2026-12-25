# Ride app specification (v1)

Decided 2026-12-23 after a five-person review (product, protocol, governance, risk, delivery). Rules in numbers: `core/rules/ride-rules.json`. Types: `core/src/types.ts`. Boundaries: `app/src/ports/index.ts`. If code and this page disagree, stop and ask the lead.

## Promise
A ride at one fixed price. If something goes wrong, five neighbors who use the app decide what is fair. Someone aged 75 can book it without help.

## Never
- Never show: USDC, token, wallet, escrow, blockchain, gas, transaction, signature, hash, smart contract, juror, mediator, dispute, bond, governance, devnet. One exception: the page "How your money is held".
- Never claim: verified, background-checked, safe, guaranteed, help is on the way, your contacts were alerted.
- Never guess a location. If it is unknown, ask.
- Never raise a price after it was shown. Never pay from GPS facts; they only suggest.
- Never tell anybody that somebody felt in danger: not the other person, not neighbors, not the town. Never let it change what they see. Never ask for details nobody will read.
- Never show another person's address, phone number or face to a reviewer.
- Never show or keep the rider's name, an exact place or the way on the driver's side once a ride is over.
- Never promise that a note is read, stops a payment or protects anybody.
- No emoji in the interface. No countdown pressure on riders.

## Words
American English: "neighbor", sixth-grade level, sentence case, short active sentences. A button says what happens ("Book this ride"), and the result uses the same words ("Ride booked"). Errors say what happened and what to do; no apologies. Spanish: usted form, natural Latin American Spanish.
Say: "Set aside until you arrive" (hold), "Pay the driver" (release), "A problem with your ride" (dispute), "Neighbor reviewer" (juror), "Practice mode: no real cars or money" (demo).

## Screens
Route files in `app/src/app/` only re-export a screen from `app/src/features/`. The lead owns route files.

| Route | Screen | What it must do |
|---|---|---|
| `/` | gate | not signed in, or not onboarded -> `/welcome`; an active ride -> that ride; else `/ride` or `/drive` by mode |
| `/welcome` | account/Welcome | language (English, Español), signing in, first name, "I need rides" or "I drive", practice-mode explanation. Signing in: cell phone number, or email as the other way, then a code of six digits. Never a password. In practice no message is sent: the code is shown in the practice box, and a made-up number is fine. Somebody who was here before starts at signing in and goes from there to the page they wanted, without the other questions. Only the person who was signed in last goes back to that page, and it is kept in the tab, not in the address. Giving up, or five wrong tries, removes the full number or email from the phone. The wait for a new code belongs to the number or email it was for |
| `/ride` | rider/WhereTo | map behind; "Where to?"; big saved places (Home first), familiar places, search. If a ride is active, it takes over |
| `/ride/pickup` | rider/Pickup | "Pick you up here?" address + map pin; Yes / choose another place. Unknown location: ask, with search and saved places |
| `/ride/price` | rider/Price | one price, large; to where; how long; "This price will not change."; needs (wheelchair, walker, help to the door, service animal); how the price is made (expandable); **Book this ride**. Not enough money: how much is missing, and **Add practice money** in place of booking, on the same page and at the same price |
| `/ride/live/[id]` | rider/Live | searching -> driver on the way (name, car, plate, minutes, sign word) -> arrived (word HUGE, then "Tell your driver this number": 4 digits) -> in trip -> arrived. Cancel with a plain confirmation. Help always visible |
| `/ride/done/[id]` | rider/Done | "You have arrived." fare; **All good, pay the driver** / **Something went wrong**; says when payment happens by itself |
| `/rides`, `/receipt/[id]` | rider/MyRides, rider/Receipt | plain list; receipt with sign word, times, price lines, how it was settled |
| `/problem/[id]` | problem/Problem | first question is safety. Then what went wrong -> what would be fair (dollar choices) -> your words (optional) -> timeline with offers, neighbor panel, result. Same screen serves the driver's side by mode; there the other person is "your rider". |
| `/safety/[id]` | problem/Safety | exact copy below |
| `/safety/notes` | problem/Notes | "Notes on this phone". The only page that shows a note, with one button to delete it. The way here is a row on Help and on the safety page. It is always there and always the same, so it does not tell anybody that there is a note |
| `/review`, `/review/[id]` | reviewer/Desk, reviewer/Case | "Your neighbors need a fair decision. About 4 minutes." facts, sketch, both sides in equal space, five dollar choices + "I can't tell", submit; "I know these people" and "Not today" without penalty; result after closing |
| `/community` | reviewer/Community | read-only: how it works, the rules in plain words, totals. Marked simulated |
| `/drive` | driver/Drive | online switch; offer (what you earn, distance to pickup, destination, needs; Accept / No thanks, no penalty); on the way; "I'm here"; type the 4 digits; in trip; "We have arrived"; done. From then on no name and no place: the area of the pickup and the distance |
| `/drive/earnings` | driver/Earnings | "Earned so far" (all of it already in My money, whose balance is shown and linked) and "Arriving later", with the date; rides, each named by the area of its pickup and its distance ("The Strip, 6.4 miles"), with the date and the part of the day |
| `/drive-setup` | driver/Setup | car details (practice car), what a real driver would need (permit checks, insurance) stated honestly |
| `/me` | account/Me | my money, name, language, my places, my people, what I need, how your money is held, community, invite a friend, switch to driving, who is signed in and sign out (rides and money stay for the next time), practice controls, start over |
| `/me/balance` | account/MyMoney | "My money": what can be spent, what is set aside for rides, what is arriving from driving, every change with its ride, add practice money. A line about driving has the ride's area, distance and part of the day. Practice money cannot be paid out |
| `/me/places`, `/me/people`, `/me/needs`, `/me/money` | account/* | `money` is the one page allowed to say blockchain; it states exactly what is and is not true today, shows the account number, and says that the key is on this phone only. A key that was damaged or is missing is replaced; this page and "My money" then say that the account number is new, until the person has read it |
| `/me/invite` | account/InviteFriend | "Invite a friend": what the friend gets (this practice app, nothing else); **Send the link** opens the phone's share window with a ready text that says "only for practice: no real cars or money" and the link; "Copy the link", then "Copied"; a square code for a friend who is there. Without a share window, copying is the main button. If copying is refused, the link is marked so that the person can copy it. A closed share window is not an error. The link is the plain address of the app (`EXPO_PUBLIC_APP_LINK`), the same for everybody. The app counts nothing and never opens the contact list. No reward and no word that sounds like one. Without an address, or on somebody's own computer: "There is no link to send yet", and how a friend can try the app on this device. Whoever opens the link sees the normal welcome page |
| `/help` | account/Help | Call 911 (tel:911, says what it does); text my people (sms: link, editable, says it does not update); problem with a ride; how it works |

Rider tabs: Ride, My rides, Me. Driver tabs: Drive, Earnings, Me. Reviewer entry: a card on Me and on the home screen when a case is waiting.

**One balance.** Only "My money" says what a person has, as a rider and as a driver. A booked fare moves from "You can spend" to "Set aside"; from there it goes to the driver or comes back. A driver's fare arrives once it is settled. The plus and minus lines always add up to "You can spend". Everybody new starts with $100.00 of practice money.

**Two people on one phone.** Each sees only their own rides, places and money. Signing out erases nothing; "Start over" erases everybody's. Damage to what is saved of one person costs the others nothing.

**Start of a ride.** Driver taps "I'm here". Both phones show the word (HERON) and the rider checks car and plate. Only the rider's phone shows four digits; the rider reads them out; the driver types them; the rider's phone checks and starts the ride with no tap. Five wrong tries lock it (rider cancels free).

**Safety screen (exact, practice mode).** Title "Are you in danger right now?" Button "Call 911" (opens the phone's dialer; "BlockAssist does not contact 911 for you."). Button "Text family or a friend" (opens a message you can edit). Panel: "This is a practice app. Nobody at BlockAssist will see this or answer you. A real service would need trained people who answer. This app has none." Button "I'm safe. Go back." It is the first choice in the problem flow. No text box. Under Call 911 the page says what to tell them: car, plate, driver, where the ride goes. To a rider in the car: "You can ask your driver to stop and let you out." To a driver: "You can stop where other people are and end the ride there." Call 911 is whole and in sight without scrolling, also at 200% text.

**"Ended" does not mean "out of the car".** The driver alone can end a ride. So the car's details, 911 and "If you are still in the car, you can ask your driver to stop and let you out." stay on the safety page after the end and after the payment. They stay on Help, one tap from the ride's page, for 24 hours or until the next ride.

**Before anybody has got in**, the page offers the ordinary Cancel and says what follows: "If you cancel, Denise sees that at once. You pay nothing." The choice is left to the person. A driver who waits at the pickup reads from what time the app lets them cancel.

**A note on this phone.** "Keep a note on this phone" keeps the time, the car, the plate and the places, for the police if the person wants that. It is not called a report, because nobody reads it. It changes nothing outside this phone: not the ride, its clocks or a problem, and nothing is sent to the town. The same sentences stand before the button and in the answer to it: "A note does not stop the payment. Denise is paid on Sunday at 6:00 PM unless you ask for money back. If you ask, Denise will see that, and will probably know it was you." A driver reads: "A note does not change your pay." The answer shows only in that visit; whoever opens the page again sees it as it always is. After the end, "Ask for money back" stands below, with the advice to do it when out of the car and away from it.

**A driver's note says nothing about the rider.** The driver's phone erases who rode and where as soon as the ride is over, and a note must not be a way around that. It keeps the driver's own car, the times and the area of the pickup, and says so before the tap and in the note: "It does not say who your rider is or where they are going, because this phone erases that after every ride. If you may need it, call 911 before you end the ride." The price: a driver who was attacked has less for the police afterwards. The public record still has the rider's address there and the exact times.

**What a note can give away.** Whoever can open the app on this phone can read it, and the page says so. Signing out takes the notes along; "Start over" erases them. It is in the saved data, which somebody who knows how can read. A deleted note leaves a random number there, so that another open tab does not bring it back: it shows that there was a note, not what it said. If the saved data is damaged and has to be set aside, the notes in it are erased, because nobody could see or delete them there. In a browser, the tab and the history call the safety page "Help", but the address `/safety/` with the number of the ride stays in the history: whoever looks there can see that the page was open, not whether there is a note.

**A fare that an earlier version put on hold** is an ordinary ended ride again, with the full time until the payment from the moment its person first opens the new version in that mode. This also holds if the trip has ended meanwhile; the time it ended stays the true one. An open question about money goes on with the time it still had; if neighbors had been drawn, new ones are drawn. A ride nobody had got into is cancelled and the whole fare goes back. What had been reported is dropped, not turned into a note: nobody was asked, and the phone may be watched. With the test program the public record never had a hold, so there only its own time counts.

**What a driver's phone forgets.** While a ride is going on, the driver needs the rider's first name, both places, the way and what the rider needs. When it is over (ended, cancelled, never answered, or stopped), the phone erases them, in what it saves and not only on the page: also from older saved data, from everybody's part of a shared phone, and from the copies kept of damaged data. What stays: the area of the pickup, the distance (exact while an amount can depend on it, then to a tenth of a mile), the fare, and the times the money depends on. The area is one of 15 fixed parts of the town, the same that an offer names. The way and the area of the drop-off are not kept. The car waits at a public place that is the same for the whole area. What the rider wrote is erased when the problem is settled, except about something left in the car: without those words nobody gets it back. The rider keeps the driver's name, car and plate, because that protects the rider. With the test program the phone also erases the number that would let somebody check a guessed address against the public record, and still refuses a ride whose terms, fare or people changed. The town no longer tells it either, however far back the phone asks. The next offer starts from the public place of the area where the last ride ended, never from the drop-off itself.

An offer goes with "No thanks", with its time, and with signing out. If the phone cannot ask the town, or the driver has signed out, its own clock decides: a ride goes once every clock that could still run is over. In practice that is 2 hours on the way or at the pickup and 12 hours in the trip. With the test program somebody else may have moved the ride on meanwhile, so it is up to 16 hours on the way, 14 at the pickup and 12 in the trip, counted from the last answer of the town. If the phone's clock was set back, the wait starts again. A clock that was wrong only for a moment adds nothing to it, and never moves the ride itself. In practice, exact figures stay as long as the played rider still has something to do, because neighbors may need them. While nobody knows whether the driver's yes has arrived, nothing goes before that time, unless the public record says that the request is closed. If a phone's wrong clock erases a ride that still goes on, the page says so, and the driver can give up the ride or, with the rider in the car, end it. Both ask first, because the phone cannot tell where the car is. What was saved in the mode the app is not in is cleaned each time the app opens. A ride that an earlier version put on hold waits until its driver comes back, but what the rider wrote about it goes after 10 days, the longest that a payment and a problem can last.

What a driver can still find out:
- What they remember, pictures of the screen, and their own words about the rider in a problem.
- The history of their map app. On the web, directions open as a Google Maps address with the exact point, and that address stays in the browser's history.
- A phone number or an address that the rider wrote about something left in the car.
- On the public record: the rider's address there, the fare and the exact times, for ever. The same rider can be recognized again.
- From what stays on the phone: area, distance and fare together narrow down where a ride went, and the exact times are in the saved data. The start of the next offer shows the area of the last drop-off.
- The test program keeps its rides in memory while it runs. It does not hand them out again, but whoever runs it could read them.
- An app that is closed erases nothing until it is opened again.

**Auto-payment.** Receipt says "Paid automatically", never "You approved". 72 hours after the ride, whoever ended it. Until then the rider can report a problem. Say the day: "Marisol is paid on Sunday at 2:14 PM". Where no ride is meant, say "after 3 days", with the number from the rule.

**If neighbors cannot decide** (two groups drawn and neither decided, or fewer than 20 riders or 20 drivers on the lists): 7 days after the report the driver is paid minus the highest refund the driver offered; a ride that never started is refunded. Say so in plain words, with the day. When the lists are too short, say it on the price page too, beside the button that books.

**Times of a panel.** Drawn 25 hours after the report, also when somebody asks for it early. 12 hours to say yes, then 48 hours to decide. A second group is drawn 92 hours after the report. A neighbor who steps aside is not replaced. Never call the panel independent: the project team writes the lists, and one other person approves them.

**How many cases a neighbor has.** At most six open at once, and at most twelve from the last 30 days that are not settled (`core/rules/ride-rules.json`, `panel`). The app asks for another case only while fewer than two wait for an answer, so that no pile builds up. Two is what it asks for, not the most it shows: a second draw can bring one more without being asked. Cases that are answered and wait for the others count towards the six, except those in which the person got no seat. If the program refuses a "yes" because of these limits, the page says that this case can be answered when another one is done, if it is still open then.

**When the other side says no.** If the other side sends words and no amount after your last amount, the page says "Marisol does not agree", shows their words first and makes "Ask the neighbors to decide" the main button. Before somebody sends words like that, the page tells them how it will be read.

**Giving in.** Until a problem is settled, either side can let the other have everything ("Drop this problem", "Pay the whole fare", "Give the whole fare back"). It is final, always possible, and never suggested.

**Votes.** "The rider, the driver and other neighbors cannot see your choice until voting ends. BlockAssist's computer can." In practice mode: "The other neighbors are simulated."

## Accessibility (tested, not aspirational)
Body 20, never below 18; buttons 22; titles 32+; targets at least 56x56 with 12 between; main button 64 high. Text contrast 7:1, icons and borders 3:1. Colour never alone. Works at 200% text on a 360-wide screen with nothing cut off. Every control has a role and a name; state changes are announced (live regions). Full keyboard use on web with a visible focus ring. Reduced motion respected. axe: 0 violations on every screen and state.

Exceptions to "12 between", with the reason. All of these are at least 56 high (WCAG 2.2 target size asks for 24):
- Rows of a list touch, with a 1 pixel rule between them. Each row is as wide as the page, so a tap beside the middle still hits the right one, and a gap would be a strip where a tap does nothing.
- The tabs at the bottom touch each other and the page edge, for the same reason.
- The keys of the number pad are 8 apart on windows under 800 high, so that the whole pad fits without scrolling.
- The map credit is a small text link (24 high). The map licence asks for it, nobody needs it to ride, and a larger one would cover the map.

Below 560 of height (a phone on its side, or a page zoomed to 400%) only the tabs keep their place. The practice ribbon and the row with Back and Help scroll with the page.

## Look: "street signs"
Road signs: few words, huge type, one meaning per colour.
- Sign green `#0B5943`: go, primary action, the route. Marigold `#FFC21A` with ink text: you, your word, your number. Red `#A3201A`: help and danger only. Ink `#12211D`. Mist `#EAF1EE` ground, white panels.
- Overpass (ExtraBold) for places, prices, the sign. Atkinson Hyperlegible Next for everything else.
- Signature element: the **match sign**, a real street-sign plate (green, white inset border, rounded corners, two bolts) carrying the word. It appears when a driver is found (one flip), on the live ride and on the receipt.
- Map: mist land, white roads, main road names only, one thick green route, sign-shaped markers. No default pins or default map colours.
- Motion: the sign flips once; the car glides; panels slide. Nothing else.
- Avoid the generic look: no gradients, no glass, no grey-card grids, no uppercase letterspaced labels, no icon-in-a-circle rows, no shadows on everything.
- Wide screens (900+): the map fills the window and the panel docks left at 460 wide. Not a phone frame.

## Money words
Integer cents. "$14.20", "$8" only when whole dollars are in a sentence. The driver gets the whole fare in v1 (platform fee 0), and the app says who set the price formula: "BlockAssist's project team, for now".

## Out of v1
Second panel or appeals, votes on rules, cancellation and no-show fees, tips, scheduling, booking for a relative, chat, ratings beyond "all good", surge.
