# Printing and assembly

How to print the parts Brick Track Designer makes, and how to put them together. It is for someone who prints and
builds LEGO trains but hasn't read the code. Lengths are in studs (a stud is 8 mm), fits in mm.

**What is and isn't confirmed.** What follows is read from the app's geometry, its own tests and its settings'
help. The tests prove the parts go together on the computer: every moving part goes in, in the way described below,
and moves through its travel without hitting anything. **The mechanism has not been printed since it last changed.**
The fit numbers come from one straight printed in October. Where this guide says something that only a print can
show, it says "not yet confirmed by a test print". [docs/test-prints.md](test-prints.md) is the kit that confirms it.

## What the project assumes

- PLA, or PETG (PETG holds a snap clamp better over the months; PLA slackens). Nothing here says either is best:
  no temperature, speed or cooling is recommended, because none has been tested.
- 0.4 mm nozzle, 0.2 mm layers.
- **No slicer supports, no brim.** Every part is exported lying on the bed the way up it prints: don't turn it.
  The small supports a part needs are built into it (below).
- Your everyday profile otherwise.

## What you get

**Print › STL** downloads the parts to print. One part is a plain `.stl`. Several are a zip, `<name>.zip`, with
one file for each part, `<name>-<part>.stl`, and a `README.txt` that lists every file, which ones carry supports,
and how the points go together. **Parts list** shows what to print and what to buy, and downloads the bought part
as a list plus a BrickLink wanted list.

The files you may meet:

| File | What it is |
|---|---|
| `track…` | Plain track, in pieces cut to fit your print bed (or into LEGO-length pieces, Settings › Cutting and joints). |
| `…-ballast` | Ballast printed apart from its track, when Settings › Ballast › Track and ballast printed is Apart. Bought track drops into one. |
| `switch-base…` | The track of a switch or crossing, whole, or cut for the bed. Its moving parts are the files below. |
| `…-throw` | The slider that carries the blades over. A longer arm under other track is `…-throw` and `…-throw-posts`. |
| `…-points-a`, `…-points-b` | The two blades (one file for both on tines when Points printed as is One part). Narrow gauge (under 4 studs): one file, `…-points`, both blades on one plate. |
| `…-spring` | A snap clamp (or, on a nail switch, an over-centre spring). |
| `…-lever`, `…-bracket` | The lever, and the 3 x 3 stud bracket it can stand on. |
| `…-lid` | The lid of an under-the-bed mechanism with Points go in: From above, under a lid. |
| `track-support…` | A pillar or beam under raised track. |
| `track-low-support…` | A low support under raised track, at its exact height where whole LEGO plates don't fit it. |
| `monorail…` | Monorail beam pieces and their supports. |

Bought track (LEGO's 16-stud straights, R40 curves and switches; BrickTracks' curves, straights and switches) is
drawn green or purple in the 3D view and is not in the STL download. Settings › Bought track says which pieces are
bought; the parts list names them.

## Printing

### The way up, and what breaks off

Print every file as it comes. Where a part needs support it has some of its own, drawn **gold** in the 3D view (the
Supports button hides them). The zip's `README.txt` marks those files `[has break-out supports]`. Snap them out
with a small screwdriver and check nothing is left in the slots.

| Where | What to take out |
|---|---|
| Under every rail end of a cut part (Settings › Cutting and joints › Supports under rail ends, on by default) | A small block under each rail tongue. It snaps off whole, and the tongue's underside has to be flat enough to slide over the next piece's sleeper. In the October prints it came out clean. |
| Under the peg and clip on ballast ends (Peg and clip on ballast ends, when it's on) | Small supports under the peg and the clip. |
| In each sprung blade (`…-points-a`, `…-points-b`, with Blade shape: Sprung, the default) | Small loose pieces in the spring pocket under the plate, 0.2 under its roof, with a slit off the two beams. Break them out: the pocket must be empty end to end, so the plate's spring flexes when you press the blade sideways. *Not yet confirmed by a test print since the plates changed.* |
| Under monorail ramp parts (`monorail…` files with a slope) | Thin upright ribs, 0.6 mm thick and 0.25 mm under the beam and its pads. Break them all out, the short ones in the pads' pockets too. *Not yet confirmed by a test print.* |
| Under the monorail points' frame (`monorail-points-frame`, experimental) | Thin walls under its bars and racks. |

Nothing else has supports: rigid blades, sliders, levers, brackets, stands and lids print with none. A snap
clamp's **two small links are loose inside it on purpose**: leave them in.

Every support is a loose body in its part's file, at least 0.2 mm clear of the part all round, so it breaks away
whole. Where something else of the part is in a support's way (ballast beside a rail end, say), the support is cut
back to keep that gap, or left out if nothing of it would stand. If something of the part is then no longer held up there,
the build says so in its warnings (*a print support at … had no room beside the part*): print that one part with
your slicer's supports on.

If you'd rather your slicer made the rail-end supports, turn Supports under rail ends off.

### Where the geometry needs care

- **The underside is hollow** (anti-stud tubes that grip a baseplate), so each track part has a roof over the
  hollows, 2 mm up, which prints as a bridge. The project's overhang check
  (`test/printable.*.test.ts`, [what it checks](#what-the-ci-checks-about-printing)) finds roof that nothing
  holds (more than 10 mm across) in every track part it looks at, from about 60 mm2 (plain sleepered track) to a few thousand (ballast, switch bases). *Not yet confirmed
  by a test print:* watch the layers over the hollows, and use your slicer's bridge settings.
- **Sleepers with gaps** (Settings › Track and sleepers › Under the rails): the rails print as bridges over the gaps between
  sleepers. Solid bed has none.
- **Ties past the frog** (Settings › Track and sleepers): *Long ties, square to the straight* is the default.
  *Square to each route* stops the long ties just past the frog; after that each route has its own ties, square to it
  and cut short in whole studs towards the other route. The rails bridge a wider gap where the ties change direction,
  and on a short switch the branch can end before its own ties fit.
- **Studs at cuts:** where a cut passes a stud, the setting Studs a cut goes through decides. *Whole on one part*
  leaves studs standing a little over the joint's edge: printed on the edge, they can snap off.
- **A part that is too long for your bed** is cut to fit (Settings › Cutting and joints). Enter your
  bed's size there first.

### The fit settings, and the test prints

LEGO studs and tubes need a fit tuned to your printer. Two numbers do it (Settings › Fits):

| Setting | Today | Bigger means |
|---|---|---|
| Stud fit, mm | 0.18 | Studs bigger: bricks grip tighter. |
| Anti-stud fit, mm | -0.09 | Tubes underneath looser: grips the baseplate less. |

The **test prints** (Templates › Test prints) are five small coupons that find them, and check the joints, a
switch and the seat for bought track. [docs/test-prints.md](test-prints.md) says what to print, in what order, how
to put each together, and has the form to fill in. Print them before a whole layout. The first one is five
two-stud straights with 1 to 5 ribs on a sleeper end: the number of ribs that fits your baseplate and bricks
says what to set. The quickest way to the two fits is **Test print 11: fit coupons**: seven small plates (20 g in
all), each with its stud fit and anti-stud fit in raised text on its tab (`S.18`, `A-.09`). Settings › Fits
sets the middle coupon's two values (the defaults above), the step between coupons (0.05 mm; 0.01 to 0.1) and how many
there are (5, 7 or 9; 7).

## Putting plain track together

![Peg and clip, pulled apart](printing-and-assembly/joint-lego.webp)

*(Two parts of a cut straight, drawn apart: peg and clip. The axle joint looks the same, with a cross-shaped hole in each
end face.)*

1. **Joints.** Parts cut for your print bed, or at a baseplate's edge, join as Settings › Cutting and joints › Parts join with
   says:
   - **Rail tongues + peg and clip** (default): like LEGO track ends. Push the two parts together along the track:
     the round peg on one goes into the clip on the other.
   - **Straight cuts:** nothing joins them; the baseplate holds them in line.
   - **LEGO axles** (with 2 ballast layers, track and ballast printed in one part; anything less is too thin for the
     holes): a cross-axle hole across each cut. Push a LEGO axle in, half its length in each part (Axle length: 2 studs
     is part 3704, 4 studs is part 3705). Not yet confirmed by a test print: the holes lining up across a cut isn't
     checked by the tests.
   - Plain track cut into LEGO-length pieces (Long track cut into: Track pieces) joins with ordinary end
     connectors, and a bought LEGO straight goes on either end.
2. **Onto the baseplate.** Parts go down onto a baseplate and grip it with their anti-stud tubes (Settings ›
   Underside). Every underside is LEGO's own: hollow inside a wall, with tubes between the studs (a single row of studs,
   as a track end's, in a channel with a pin between each two). Along the edges is the default: firm, and comes off
   again. Every stud (a tube between every four studs, as a LEGO plate) grips harder. Cut at
   baseplate edges (Print bed and cutting) keeps every part on one baseplate.
3. **Rail tops** should be level across a joint. *Not yet confirmed by a test print.*

### Bought track in printed ballast

![Track lifted out of its ballast seat](printing-and-assembly/track-in-ballast.webp)

With ballast and bought track, you print the ballast and drop LEGO's or BrickTracks' track into its seat (the picture
shows printed track over its ballast: bought track drops in the same way). Lay it in; it should drop in and sit flat, with a little slack all round: Settings ›
Bought track and Ballast › Track fit in the seat sets that gap (0.2 mm today). Print **Test print 5** first: it
is one such seat.

### Tables, and seams

Where the layout stands on tables or modules (Tables, in the tools on the left), track is cut where one table meets the next, so
the parts list can say what goes on each table. Each table's parts join as above; the seam between tables is where
the layout comes apart.

## Putting a switch together

Print every file of the switch (the zip's README.txt lists them), take out the supports (above), join the track
parts of the switch base with the joint you chose, and press them onto a baseplate. Then the moving parts go in
**in this order**. The app's assembly tests try each moving part going in, in the way described, against the track and
against the parts already in: that is what the directions below rest on. They don't try the whole sequence one part after the next.

Whichever mechanism, finish the same way: **move the lever (or push the blade): both blades should go over together
and close against their rails.** Then roll a wheelset through every route, both ways, with the points set each way.

### Blades on top (the default)

![A switch, exploded: from the bottom, the base, the slider, the two blades, the lever](printing-and-assembly/switch-blades-top.webp)

*(Picture: the parts lifted out of the base in tiers, the first to go in lowest: slider, then blades, then lever.)*

1. **The slider** (`switch-throw`): down through the opening where the lever will go, then along its tunnel under
   the rails, till its posts stand up where the blades go. (With a two-part slider, under other track, the part with the
   posts goes in from above onto its bar, as the blades do.)
2. **The blades** (`switch-points-a`, `-b`): from above, each onto its pin and onto the slider's post.
   - *Sprung blades* (default) sit on a LEGO stud and have a lip over their front end on the bed: tip the blade
     so its front edge goes in **under the lip first**, then lower it onto its stud.
   - *Rigid blades, Snap lip on the pin:* press down; the hole snaps over a small lip on the pin.
   - *Rigid blades, Lip over the front:* as sprung ones, front under the lip first.
   - *Rigid, realistic:* these tuck under the stock rail's head, so they go on **open** (turned on their pin, the
     slider at its other end) and are then swung closed.
   - *Narrow gauge (under 4 studs):* one part, `switch-points`, with both blades on it: two plates don't fit between
     rails that close. It goes on as one blade does, onto its one pin and the slider's one post; one blade closes as
     the other opens. (Moving blades: One still makes the single-point switch, with one blade and the other rail fixed.)
3. **The lever** (`switch-lever`): press it in between its two ears till its pivot clicks in, its foot in the slider.

With sprung blades, a train trailing through the wrong way pushes the blades over and they spring back. With rigid
blades, set the points first. Lever click keeps the points where they are set (Points kept set by: Lever click).

#### Lever on a bracket, or a switch stand

- **Bracket** (Throw: Lever on a bracket): the `…-bracket` is a 3 x 3 stud plate that presses onto the studs on the track
  part's arm (two rows of three round where the lever goes); the lever then goes into the bracket's ears as above.
- **Switch stand** (Throw: Switch stand, a ground throw): a handle beside the track that locks at each end. It is the file called
  `…-lever` and goes in where the lever would, between its ears. It locks, so a train trailing against it derails unless the blades spring back.

*The bracket and stand are put in the same way as the lever in the tests. Not yet confirmed by a test print.*

#### Snap clamp

![The same, with a snap clamp](printing-and-assembly/switch-snap-clamp.webp)

Points kept set by: Snap clamp. The `…-spring` is one flat part with two small links printed loose in it:

1. Slider, then
2. the clamp, dropped over its two bosses and sprung open over the slider's post: between the blades with rigid
   blades, on the lever's arm (the lever a stud further out) with sprung blades. Don't take the links out.
3. Blades, then lever, as above.

The app's README.txt puts the spring after the slider and before the blades. `docs/test-prints.md` puts it last. The
assembly tests don't try the clamp, so the order is **not confirmed**: whichever lets it drop over its bosses.
The settings help gives its holding force as about 0.25 N, and says a print 0.2 mm out changes that by a fifth. *Not yet
confirmed by a test print.* Print it slowly. Where there is no room for a clamp the lever clicks instead, and the build says where.

#### Nail switch (no lever)

![A nail switch: slider and spring, then the blades](printing-and-assembly/switch-nail.webp)

Throw: Nail switch. There is no lever, no arm. The slider stays under the blades, held at each end by an over-centre
spring: slider, then spring (its rings pressed over their pins), then blades. Push a blade over with a fingernail in the notch on its plate.
Trains can trail through. The settings help says the over-centre spring is "worked out, not yet printed", and that it
may not hold: *not yet confirmed by a test print.*

#### Three-way

![A three-way: one slider under both blades, one lever](printing-and-assembly/three-way.webp)

- **One lever** (the default): one slider under both blades, one lever. Put in the slider, both blades, then the
  lever; it clicks at left, straight and right.
- **Two levers** (Settings › Levers and throws › Three-way switches worked by): each blade has its own slider and
  lever, one each side. Do the steps above once for each blade, left with its lever on the left, right with its lever
  on the right. Both levers thrown at once set no route: a train derails there.

### Under the bed, on spring tines

![A switch with its points under the bed](printing-and-assembly/switch-tines.webp)

*(Picture: seen from below, the slider, the points and the lever drawn out of the base, the slider nearest it.)*

Mechanism: Under the bed, on spring tines. The moving parts sit in pockets under the bed and go in **from below**,
the lever from above.

- *Points go in: From below* (default). The pockets open through the bottom: fit the points **before** you press
  the track onto the baseplate.
- *From above, under a lid* (needs ballast): a lower layer holds the moving parts, and the deck with the rails clips on
  top with studs. The `…-lid` goes over the points last.

The README.txt order is: throw (slider), spring, points, lever, lid. Points printed as One part has both blades on one
pivot; as Two parts each blade has its own pivot and spring. The spring tines are thin (Spring thickness 0.9 mm):
*not yet confirmed by a test print.*

## Raised track on pillars

![Pillars and a beam](printing-and-assembly/raised.webp)

A route given a Height (its card › Place) stands on **printed pillars** (Settings › Track and sleepers › Raised track stands on),
every 16 studs: a beam across under the track, on two pillars beside it, each on a flared foot, one part each. The
beam has a 2 x 2 of studs on top that go up into the track's underside. Print the pillar parts, press their feet
onto the baseplate, and set the track on the beams. The parts print as they stand: the beam is a bridge from pillar
to pillar, the feet slope at 45 degrees. Or choose LEGO bricks: stacks of 2 x 8 bricks and plates, in the parts list.
(Track less than a brick up is on those with printed pillars too.)
The pillars keep clear of track on the baseplate: where it runs so close beside the raised track that they have no room
(8 studs, middle to middle), a stack of LEGO 2 x 8 bricks and plates under the raised track takes their place.

LEGO goes up in whole plates. Where that's more than 0.5 mm off the track's height (a grade that doesn't climb whole
plates every 16 studs), a **low support** is printed at the exact height instead, `track-low-support1` and on, in the
stack's place: a block 64 x 16 mm across under the track's middle, its top tilted to the grade.

![Low supports](printing-and-assembly/low-support.webp)

*(Printed ones orange, LEGO green. Below, from above and from underneath: a flat one 1.6 mm high, one 4.8 mm high, and
one round a curve, where the studs under it run at an angle.)*

- On the baseplate it's one part, 1 to 9 mm high. Higher up, with LEGO bricks, it's 3 to 6.2 mm high and goes on top
  of the whole bricks and plates (or the 2 x 14 plates) the parts list has for that place.
- Its underside grips studs as the track's does, and its studs on top go up into the track. Under about 3 mm it's a flat
  plate with holes the baseplate's studs stand through: it only holds the track up, the next ones hold it in place.
- It prints as it stands, flat side down, with no supports.
- They differ by tenths of a millimetre, so keep them in order: they're numbered from the grade's foot up, and the
  README.txt in the STL download has each one's height and how many plates of LEGO go under it.
- Less than 1 mm up nothing is printed (it would be too thin): the build says how many places have nothing. The track
  bridges them, held at the places either side.

## Monorail

Monorail pieces (`monorail…`) are beams with ends you choose (Settings › Monorail): hollow studs out of the sides (like
LEGO monorail), two studs on top in recesses, or plain. Each end has two LEGO cross-axle holes (Joining axle length 2 studs
by default) to pin pieces together with axles. A **support** every so many studs (Support every, studs) is a part of its
own: its base grips the baseplate and the beam sits on top. Parts are cut over a support where they can be. Printing is as above: no slicer supports.

A support is always a plain column: whole bricks and plates tall, its top level, its studs straight up. Under a **ramp**
the beam carries a level pad over each one, its stud holes straight down: mid-part the pad is set up into the beam (as
LEGO's ramp pieces have it: 5 plates up under the lower one's middle, a brick below the top under the upper one's);
under a joint between two parts half of it is on each part's end and hangs a little below the beam. (Settings › Monorail › Ramp joint over a support: with No axle holes there, those two ends have no axle holes and the half pads sit up in the beam as mid-part, the support LEGO's height; with Never cut over a support, ramps are cut clear of their supports, so every pad is mid-part.) Ramp parts print
tilted on thin ribs that break away (0.25 mm clear of the part); a pad has ribs of its own, pull them out of it too.

**Banked curves** (Settings › Monorail › Bank curves, degrees; 0, the default, is level): every monorail
curve leans in, the outer side up. Only the top tilts: the running surface turns about its inner edge, so the inner
side keeps its height and the outer side is taller by the beam's width × tan(bank) (about 5.6 mm at 10°), and the
ridge and its rack stand square to the tilted top. Both sides stay upright, and the footprint, the flat underside,
its anti-studs, the support sockets and the label are as on a level part, so a banked part prints flat with no
supports and stands on its support columns as level track does. The side studs and axle holes stay where they are on
a level part, so parts join as usual, mid-curve too (both sides of a joint have the same tilt there). The tilt eases
in from level and out again inside each curve (Bank transition, studs: 20 by default, made longer by itself so the
outer edge never climbs steeper than 1 in 8; the top twists smoothly, in steps of 2 mm at most), so the beam is level
where a curve meets straight track, points, a crossing, a ramp or the end of the beam; a curve too short for both
transitions tilts less, and the build says so. Set 10° at most: in a reference design's tests 10° ran well, at 15°
the train derailed leaving the curve and at 20° it fell off (the build warns above 10°). A curve can have a tilt of
its own (its card › bank °; 0 keeps that curve level). Curves on a ramp are not banked. Not test-printed yet: print
one banked curve and run a train through it before a whole loop.

**Monorail points** are LEGO's own points (2889 right, 2890 left): 32 studs straight, the branch ending 20 studs on and
8 studs to the side at 45°, so a set drops in where a LEGO one goes. Nine parts (`monorail-points-…`): **base**, **deck**,
**slide** (the two racks), **wheel**, **link**, **linkb** (the second link), **lever**, and the two teeth, **tootha**
(straight exit) and **toothb** (branch): the same part twice. All print flat as their files lie, the teeth with their
fin up. The slide's file has thin breakaway walls under its racks: snap them off. To put a set together:

1. The **wheel** onto the post in the base, its three pins up.
2. The **lever** into its housing beside the straight exit, its pins up and its two studs out to the side.
3. The **link** down onto the wheel's short pin nearest the lever and the lever's near pin.
4. The second link (**linkb**) onto the wheel's other short pin, its own pin up, lying along the branch.
5. A **tooth** onto the lever's far pin, its fin towards the straight exit, its nose down in the pocket at the end of
   the rail on the floor. The other tooth onto the second link's pin, its fin towards the branch's end, its nose up
   on the rail there.
6. The **slide** into the **deck** from the side away from the branch: its three bars into the deck's three slots, the
   racks on top, the bars' feet underneath.
7. The deck, with the slide in it, down onto the base's studs: the wheel's tall pin up into the slot under the slide's
   middle bar, each tooth's fin up into its slot in the rack. Press it home.

Push the lever along the track (25 mm) to set the points: it clicks into place at each end. A 1 x 2 plate on its two
studs makes a handle, as on LEGO's.

**They set themselves**, as LEGO's do. The tooth of the exit the points are not set for stands 3 mm above the rack;
the other is drawn back and down, level with the rack's top. A train coming in from the exit the points are not set
for pushes that tooth along before it, which throws the points for it; the tooth goes down under the train as the
lever clicks home. A train on the route the points are set for touches neither tooth. The fins are thin (1.2 mm):
print the teeth in a tough plastic if they break. Monorail points clearance (Settings › Fits) is the gap round the moving
parts.
*Not yet confirmed by a test print.*

## When it doesn't fit

| What you see | Try (Settings) |
|---|---|
| Track is too hard to press onto the baseplate | Anti-stud fit, mm: **bigger** (-0.09 today; the test print's ribs 1 to 5 run 0.01 to -0.19) |
| Track is loose on the baseplate | Anti-stud fit, mm: smaller |
| A brick is too tight on the track's studs | Stud fit, mm: smaller (0.18 today) |
| A brick is loose on the studs | Stud fit, mm: bigger |
| Parts grip the baseplate too hard to pull off | Grip on the baseplate: Along the edges (not Every stud) |
| Bought track too loose or tight in its seat | Track fit in the seat, mm (0.2) |
| Joints won't go together, or are loose | Parts join with: try the other kind; print Test print 2 |
| Rail-end supports leave stubs | Supports under rail ends off, and let your slicer do it |
| Wheels rub in a switch or crossing | Flangeway width and depth, mm (3 and 3); Check rail width, mm (1) |
| A flange touches a sprung blade's plate | Flange relief in sprung blades |
| The open blade's back touches the wheels, or the blades don't close | Blade throw, mm (3), Points clearance, mm (0.3) |
| The lever doesn't hold the points | Points kept set by: try Snap clamp; Spring preload, mm (1) |
| A part leaves slots full | Break the supports out again; check the pocket end to end |
| A stud snaps off at a cut | Studs a cut goes through: Taken off |

## What the CI checks about printing

Every change is tested: each part of eighteen representative designs, in the way up it is exported, has no
overhang beyond what the project allows without supports (faces facing down steeper than 45 degrees, unless they are held by the
part's own break-out supports, are a slope of 45 degrees or less, or are a bridge held both sides and 10 mm
or less across), and no floating island (a bit of a layer, 0.2 mm, resting on nothing in the layer below). Where a design fails, the exact part and place is
written down in `test/printable.shared.ts` (`PINNED`) to be fixed, and the test fails if it gets worse. That
is a check of the geometry, not of a print. And every part of every template and saved design is checked for its
supports: its file holds the part and exactly the supports the build made, each loose, none closer to the part than
the gap, none standing more than 7.5 mm outside it.
