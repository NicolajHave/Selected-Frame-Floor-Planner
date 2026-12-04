# Selected Frame — Shop Planner

Internal tool for planning Selected Frame shop layouts in 2D and 3D.

Import the store's floor plan, trace the room with exact wall lengths,
add doors and windows, place fixtures from the SIS catalog, check the
layout and the result in 3D, and export a scaled PDF drawing with parts
list.

> Read [`ARCHITECTURE.md`](./ARCHITECTURE.md) before changing the data
> model or adding a new render adapter.

## Quick start

```bash
npm install
npm run dev
# open http://localhost:3000
```

Other scripts:

```bash
npm run build      # production build
npm run start      # serve the production build
npm run typecheck  # tsc --noEmit
npm test           # unit + end-to-end tests (run `npm run build` first)
npm run test:unit  # pure TypeScript tests, no browser
npm run test:e2e   # drives the production build in headless Chromium
```

The first e2e run needs a browser: `npx playwright install chromium`.
CI (`.github/workflows/ci.yml`) runs typecheck, unit tests, build and
e2e tests on every pull request and push to `main`.

## Deploy

Vercel deploys `main` to production and every pull request to a preview
URL. No environment variables are needed.

## How it works

1. **Import the plan** (right panel, nothing selected): a PDF (first
   page) or image of the store. Click two ends of a known distance — a
   dimension line or a wall — and type its real length to set the scale.
   Use **Move** to drag the plan, the slider to fade it.
2. **Draw the room**: click **Draw area**, click the first corner, then
   click further corners — or type a length in mm and press `Enter` to
   place the next wall exactly, in the cursor's direction (snapped to
   45°). Close by clicking the first corner or pressing `Esc`.
3. **Fix the walls**: click the room to number its walls and edit each
   length in the panel. The room keeps its shape — the opposite parallel
   wall absorbs the change. **Click a wall** to give it its own height,
   make it **transparent** (glass or an open side: dashed on the plan,
   see-through in 3D) or add a door or window to it. Double-click a wall
   to add a corner there. **Drag a wall** to move it in or out (or type
   the distance in its panel): it stays parallel and the walls beside it
   grow or shrink along their own lines to meet it, so every corner
   keeps its angle. Doors, windows and wall points stay where they are;
   fixtures standing against the wall go with it. A stretch of a
   straight wall (between two added corners) comes out square, as a bay
   or a niche, and goes again when it is dragged back into line. `Alt`
   leaves the grid out of it.
   **Curved walls**: a wall can be an arc instead of a straight line —
   mostly an open side, where a shop front follows a curve. Select the
   wall and drag the round knob at its middle out of the room or into
   it (in steps of 50 mm; `Alt` for any), or type its **Bow** in the
   panel: how far its middle lies from the straight line between its
   corners, with a minus for into the room. It is an arc of a circle
   through both corners, a half circle at most; the panel says how long
   the wall is along the curve and the circle's radius. A double-click
   on the knob (or **Make it straight**) takes the curve away. The
   floor follows the curve — in the plan, the floor area, the 3D view
   (a solid curved wall stands as short straight pieces, each cut away
   as the camera turns) and the PDF, whose plan gives both lengths
   ("10.000 straight · 10.265 along the curve"). The layout check, the
   distances and the automatic proposal work with the room's real
   shape; wall units put against a curve stand on it where they are
   put, turned the way it runs there. A curved wall takes no doors,
   windows or wall points yet: add a corner either side of where one
   goes (a double-click on a curved wall adds a corner *on* the curve,
   and both stretches keep the curve) and straighten the stretch
   between them. Corner angles and typed wall lengths are those of the
   straight lines between corners. Kept as `curve` on the wall's
   settings (`RoomPolygon.walls`); everything that works a room out
   does so on `flatRoom(room)` (geometry/curve.ts), the room with its
   curves as short straight walls.
   **Round a corner**: click the corner, give a **Radius** under
   "Round the corner" and press **Round it**. The corner becomes two
   corners with a curved wall between them, an arc of that radius that
   runs smoothly into both walls (it says so when the radius is larger
   than the walls allow, or a door is in the way). A curved wall's
   panel has its **Radius** beside its Bow (either can be typed), how
   long it is **along the curve** — what a wall panel has to cover —
   and the angle it turns through; the plan writes "⌒ 2.36 m ·
   R 1.50 m" at the curve and the PDF both lengths and the radius.
   **Add a corner** without drawing again: **Draw area** on a room
   that is already drawn does not throw it away — the next click on a
   wall adds a corner there (so does **Add a corner** in a corner's
   panel, and a double-click on a wall); "Start over instead" in the
   banner is how the room is drawn anew. A room that was not closed
   yet is gone on with.
   **Offset walls and niches**: cladding or a false wall built in
   front of the shop's real wall, to set niches into so fixtures look
   built into the wall. Draw the real walls as they are; then select a
   wall and give it an **Offset wall** — how far it stands out from the
   wall (100, 200 and 300 mm are one click; 20–2,000 mm can be typed),
   wall by wall, or **The same on every solid wall**. At a wide corner
   (over 120°) it is cut square where its wall ends; up to that it
   runs on to the wall beside it; and two offset walls meet in a mitre
   at any corner, round an outside corner too. **+ Niche** in that section
   (or "Niche" in the library's doors and windows, or a right-click on
   the wall) cuts a recess in it back to the real wall: 1,600 wide and
   from the floor to 2,400 until its width, height, bottom and place
   along the wall are changed in its panel or dragged on the plan. The
   room to stand in follows: fixtures snap to the offset wall's face
   or, in a niche, to the real wall behind it, a niche is exactly as
   wide between its sides as it says, and the layout check counts the
   offset wall as wall. A niche whose bottom is above the floor is a
   recess only — the floor ends at the face under it (dashed on the
   plan). The wall's panel says what it takes to build: the face's
   length and height, the **panel to clad it** in m² (less its niches,
   doors and windows) and the floor it stands on. The floor area in
   the summary stays that of the room as built. Doors and windows in
   the wall go through the offset wall too; wall points sit on its
   face. A curved wall and an open side take none, and a wall is not
   curved or opened while it has one. Drawn on the plan and in the PDF
   as a grey band, built in the 3D view and the elevations; taken off
   again with **Take it off** (its niches go with it). Beside a curved
   wall it is cut to the curve. Kept as
   `lining` on the wall's settings and as openings of kind `niche`;
   `flatRoom(room)` is the room to stand in (with offset walls and
   niches), `shellRoom(room)` the room as built (geometry/curve.ts).
   **Click a corner** to type its angle (the one
   inside the room): choose which of its two walls turns — it is marked
   on the plan — and it turns about the corner, its far end following
   the wall beyond, which keeps its direction (or tick that the wall
   keeps its length instead).
   **Floor & walls** (in the panel with nothing selected, or with the
   room selected): the kind of floor — wood, herringbone, concrete,
   tiles, linoleum, terrazzo, carpet — in one of its colours or one of
   your own, and the colour of the walls (the list has the concept's own
   wall colour, NCS S 1005-G30Y); a wall can have its own colour
   (click it). They show in the 3D view and the PDF's pictures.
   Someone with a **view-only link** can choose them too, with "Floor &
   walls" above the plan: for their own view, kept with the link, and
   offered to the plan's owner as a suggestion ("Use in the plan" or
   "Dismiss"). It changes nothing in the plan by itself.
   **Floor zones** (**+ Zone** in the top bar): drag out a part of the
   floor that is not like the rest. A zone can lie some **steps up or
   down** (Raised or Lowered in its panel, the number of steps and the
   height of one — 170 mm unless you say otherwise), be laid in **a
   floor of its own** (chosen like the shop's), or be a **walkway** —
   or more than one of these at once. It is a rectangle: drag it to
   move it, its handles to resize it, the knob to turn it; its corners
   land on the room's corners, and where it reaches past the walls only
   what is in the shop counts, so it can simply be dragged out wall to
   wall (an L-shaped area is two zones). The steps are inside the zone,
   along the sides they are on — left to itself every side that is not
   at a wall, or the sides you choose under **Steps on**; the other
   sides are a straight edge. On the plan a raised floor is lighter and
   a lowered one darker, each step is a line, a walkway is hatched, and
   a small tag says what the zone is ("Raised floor · 2 steps up ·
   +340 mm"), or the name you give it. In 3D the zone is built: a slab
   per step, or a pit with its steps in it, in its own floor or the
   shop's, and what stands on it stands at its level (the walk-through
   goes up and down with it). The layout check says when a fixture
   stands across a zone's edge or on its steps (**Level**) or in a
   walkway (**Walkway**), and the automatic proposal keeps both clear.
   The PDF draws the zones on the plan with their tags; the elevations
   show a raised floor at the wall and measure what stands on it from
   the shop's floor. Zones are part of the floor plan: the same in
   every layout variant, and held by **Lock floor plan**. They are kept
   in `Project.zones` (lib/zones.ts).
4. **Doors & windows**: pick one in the library and click a wall — a
   preview shows where it goes. Openings stay clear of corners and of
   each other. Drag one along its wall (or onto another), drag its
   square ends to change the width, and set height, sill (windows),
   hinge and swing in the panel.
5. **Wall racks**: **Build a wall rack…** at the top of the library puts
   wall units together side by side with a 3D preview. **Place on plan**
   and click next to a wall: the rack snaps to it as one piece. Select it
   and **Edit rack…** to change its units later; the parts list and PDF
   count each unit. The drawing is the editor: click a unit in it and
   the tools under the drawing move it left or right, change it for
   another unit in the same place, take it out, turn a mirror or the
   Category Library's library section to the other side, and hang a
   front hang on either end of its sidehang bar. A unit added from the
   list goes in after the unit that is picked (at the end when none
   is). What hangs on or lies in a unit follows it when it is moved. A
   mirror or Category Library unit on its own is turned from its panel
   (**Which way round**); `mirrored` on the fixture keeps it, one entry
   per unit.
6. **Electrical & notes** (library): sockets, double sockets, network,
   LED logo power, screens and switches go on a wall at a height you set
   (with a note for the electrician); floor boxes go anywhere on the
   floor. **Note** writes text on the plan, with an arrow if you want
   one. The PDF gets an **Electrical Plan** page (E1, E2… with type,
   wall, height and note), the outlets are drawn into the wall
   elevations at their height, and notes appear on the plan view.
7. **Fixtures**: pick a catalog item and click the floor. Wall units,
   logos and wall screens snap to the nearest wall (`Alt` places
   freely); logos hang at 2.4 m and need walls of at least 2.6 m.
   **Wall screens** (Screens in the library) are an upright screen in a
   steel frame, straight on the wall, in 55", 65" and 75", hung with
   their middle 1.5 m up. A **front hang** (an arm that turns garments
   to face the room) is added from a wall unit's own panel, like signs
   and trays: one at the left or the right end of each sidehang bar, in
   hole 10 from that end. Neither has a drawing, an item number or a
   price yet: they are modelled after photos (see Catalog and 3D
   models) and say "no item number" in the parts list. A **pillar** and
   a **box** (the placeholder that is not from the catalog) can be
   **round**: choose Rectangular or Round under Dimensions in its panel.
   A round one has a diameter, is drawn round in the plan, the 3D view
   and the PDF, and is in the way only where it is: its outline, not
   its square, is what the layout check and the distances measure to.
   Dragged fixtures snap to the
   ones around them: edges and centres line up, and they stop exactly
   the minimum aisle (900 mm) from the neighbour next to them — orange
   lines show what they snapped to. **Rows set their own spacing**: in
   line with two others, a fixture falls into the gap those two have
   between them (the first two of a row decide, the next ones follow),
   and between two it stands as far from the one as from the other; both
   gaps are shown while it is held. A **floor rack** moved against a
   wall turns to lie along it — 0° along a wall across the plan, 90°
   along one down it — unless **Turn along a wall it is moved against**
   is unticked under Position & rotation (remembered in this browser;
   `Alt` moves one freely). A **library fixture has the size it is made
   in**: its Dimensions are shown, not typed; only a box (and a pillar)
   can be resized. No names are written over fixtures on the plan: the
   panel has them, and the pointer resting on a fixture shows its name.
   Dragged or placed close to a wall
   (or partly into it), a free-standing fixture stands flush against the
   wall's inside face — in a corner against both walls — so it never pokes
   through and the layout check has nothing to say; drag it further out
   to leave the wall. `Alt` places freely.
8. **Several at once**: shift-click fixtures, pillars or notes, or
   shift-drag a box on the floor (`⌘A` selects all) — in the plan and
   in the 3D view alike. Drag one to move them all; the panel lines them
   up (left, centre, right, top, middle, bottom), spaces them out evenly
   (the two outermost stay, the rest get equal gaps), rotates,
   duplicates or deletes them.
   **Group** them (`⌘G` / `Ctrl+G`, the panel or the right-click menu)
   and they stay together: a click on one selects them all, and they
   move, turn and copy as one — a copy is a group of its own. A group
   with a locked fixture in it stays put as a whole. One of a group can
   still be opened on its own from the group's list, to change what is
   its own (a rack's units, its signs, its name). `Shift + ⌘G` /
   `Ctrl+Shift+G` takes the group apart; nothing moves. Groups are kept
   with the plan (`groupId` on fixtures, pillars and notes).
   `⌘C` / `Ctrl+C` copies the selection (with accessories) and `⌘V` /
   `Ctrl+V` pastes it under the pointer — in the same plan, another
   layout or another plan in this browser.
   **Right-click** (without dragging — a right-drag still pans) opens a
   menu for what is under the pointer: a fixture or the selected group
   (duplicate, copy, rotate, lock, delete; for a fixture that stands on
   a wall, **Centre on wall n** puts it in the middle of that wall's
   inside face), a door or window, a wall (add
   a door, double door, window or opening right there, add a corner, wall
   properties) or the floor (paste here, add a note or pillar, measure
   from here, select all). With a tool in hand, right-click puts it down.
9. **Distances and layout check**: the selected object shows its
   distance to the nearest wall or object in each direction. Each of
   those numbers can be clicked and typed: `Enter` (or clicking
   elsewhere) moves the object so the distance is exactly that, `Esc`
   leaves it; one undo step each. What is locked stays where it is, and
   one of a group takes its group along. (With several selected there
   are no distances to type.) The panel
   (nothing selected) lists overlaps, objects in walls, blocked doors and
   aisles narrower than the minimum (900 mm by default, editable); they
   are marked on the plan and counted in the footer. **Measure** (top
   bar) is a measuring tape: click two points — corners of walls,
   fixtures, pillars and door openings snap, `Shift` keeps it straight —
   and **Keep on plan** leaves it as a dimension line, which the PDF
   shows too. In the tool, × on a dimension removes it.
10. **3D View** shows the room with openings and the catalog models;
   objects can be selected, dragged and placed there too. Walls facing
   the camera are cut away so you can always see into the shop.
   **Walk through** puts you inside at eye height (1.65 m), just inside
   the door: drag to look around, W A S D or the arrow keys to walk
   (Shift: faster); walls and fixtures can't be walked through. A small
   map shows where you are — click it to jump. **Snapshot** saves the
   current view (overview or walk) as a PNG.
11. **Layout variants**: **+ Layout variant** (top left of the plan)
   tries another layout of the fixtures in the same room — a copy of the
   current one or an empty one. Tabs (Layout A, B, …) switch between
   them; the room, walls, doors, pillars, electrical points and notes are
   shared. The active tab's menu renames, duplicates or deletes a layout.
   **Automatic proposal…** (same menu) lays the shop out for you as a new
   layout tab: **Brand shop** (a welcome table with mannequins facing the
   entrance, fewer fixtures with wider aisles, signs on the racks) or **Volume shop** (wall racks along every
   free wall and rows of floor racks). From 30 m² every proposal has an
   entrance / impact zone — the Iconic Table (only ever one) on a carpet
   facing the entrance with a mannequin either side of it on the carpet —
   and a Volume Table (two from 60 m²); every proposal with a solid wall
   gets a logo — the LED logo from 30 m², the stainless steel one below —
   centred over the leftmost wall unit of the wall facing the entrance
   (or centred on that wall when it has no units); volume shops pair
   their floor racks end to end with the aisle around the pair; the number
   of floor racks follows the shop's size, and no wall racks go against
   transparent walls. Every fixture keeps at least the
   minimum aisle (900 mm by default) to the next one and to the walls,
   doorways stay clear, and the result passes the layout check; then
   adjust it like any other layout.
   **Compare** puts them side by side: fixtures, price, €/m², hanger
   capacity, shelf metres, layout problems and the budget. View-only
   links can switch between the layouts too; the PDF names the layout.
11. **Parts list** (right panel, nothing selected) totals units, weight,
   hanger capacity and **price** (EUR, with €/m² of floor), and exports a
   CSV for Excel with SKU, unit and total price, price source and
   supplier. Wall rack columns are added automatically: one at each end
   of a run of wall units and one between units. Prices come from
   `src/lib/prices.ts` (the &elements quote; wall units, columns and
   accessories, which the quote prices part by part, from the system
   price list, marked †); a shared view-only link never shows them, and
   the PDF includes them only when you tick **Prices in the parts list**.
   **Order for the supplier…** makes an order from the parts list as it
   stands: one per supplier the price list names, and what it names no
   supplier for — the mannequins, anything without a price yet — goes
   on the main order with the fixtures; as
   an A4 sheet (PDF) to send and a spreadsheet (CSV) to work on. Each
   line has the item number, SKU, size, weight and quantity, and the
   prices when **With prices** is ticked. You fill in who it goes to, a
   reference, where and when the goods are wanted, a contact and a note;
   that is remembered for the plan in this browser and is not part of
   the plan, so filling in an order never counts as a change to an
   approved plan. The order says how the plan stands — approved (by
   whom, when, which version), changed since, or not approved — and
   names what is on the plan but not in the catalogue, which it leaves
   out. A view-only link has no order.
12. **PDF** (top bar) exports an A3 presentation: cover, what the concept
   asks of the site plus your notes for this draft, the shop in 3D from
   four sides and as an isometric (the walls tagged W1, W2 … as on the
   plan), the plan to scale (numbered fixtures, wall dimensions, title
   block), an elevation of every wall — the wall alone as the backdrop
   with what stands at it in firm line and the rest of the shop faintly
   in front — with a height ladder (wall top, fixture tops, logo
   bottom/top, door heads) and, under the picture, the measures along
   the wall in mm: doors and windows, the fixtures that stand against
   it with the gaps between them, and the whole wall. These are taken
   along the wall's inside face, between its neighbours' inside faces
   (what a tape between the finished walls shows), in whole millimetres
   that add up to the wall. Then the parts list and layout check. For a cloud plan the cover
   carries the shop's **live 3D link** with a QR code: a view-only link
   (the same one on every export) that opens the latest version straight
   in 3D, so a partner or sales rep can walk around the shop while
   reading the PDF.
13. **Cloud plans** (sign in with the same @bestseller.com account as the
    other Selected tools): **Cloud → Save to cloud** keeps the plan in the
    shared database and saves every change automatically. **Share**
    invites colleagues as editors or viewers, or creates a view-only link
    for people without an account (e.g. the store or the installer);
    links can be revoked. If someone else saved a newer version while you
    had unsaved changes, you choose: load theirs, keep yours, or save
    yours as a copy. **Versions** keeps up to three earlier versions of
    each cloud plan: one automatically when work resumes after a break of
    30 minutes or more, and any you keep yourself with **Save version**
    (with a label, e.g. "Before moving the fitting rooms"). **Restore**
    puts one back; Undo brings the current plan back.
14. **Comments** (cloud plans and view-only links): **Comments** (top
    right of the plan) opens the discussion. Colleagues comment as
    themselves; people with a view-only link (the store, the installer)
    give their name. **Pin to the plan** ties a comment to a spot (and the
    layout on screen) — it shows as a numbered pin. Owners and editors
    **Resolve** comments (and can reopen them). New comments are fetched
    every 30 seconds.
14. **Approval** (view-only links): whoever opens the link can press
    **Approve**, give their name and a note if they like, and so approve
    the plan exactly as they see it. The plan is kept as it was approved
    (the five latest approvals); **Share → Approval** shows who and when,
    and **Open this version** puts the plan back as it was then. Nothing
    is locked: change the plan and it says "Changed since approval" — under
    its name, in the list of cloud plans and on the link, where it can be
    approved again. The PDF of an approved plan carries an **APPROVED**
    stamp with who and when; a plan changed since is not stamped. With a
    mail service set up (see `supabase/migrations/*_fp_approvals.sql`),
    the owner and whoever made the link get a mail on approval.
    **Share** also shows, for each link, how often it was opened and when
    first and last — to owners and editors only; no address or device is
    kept, and people on the plan are not counted.
14. **Guided tour** (**File → Guided tour**, or the address `/?tour=1`):
    a walkthrough of the whole planner on a built-in demo shop. Each step
    puts the planner itself in a state — the room, the proposal, the 3D
    view, the floor — lights up the part it talks about and dims the
    rest. **→** and **←** (or the buttons) go on and back, **Esc** leaves;
    in the 3D steps the shop can be turned meanwhile, and where a step
    has something selected (the group, a rack with its distances) it can
    be tried there and then. Nothing of the demo
    is saved, and the plan in this browser is as it was afterwards. The
    steps are in `src/lib/tour/steps.ts`, the demo shop in
    `src/lib/tour/demo.ts` — a room of 11 × 7.5 m whose right wall bows
    out a little, with a platform two steps up in the back corner in a
    floor of its own and an offset wall with a niche in front of the
    back wall, laid out by the planner's own proposal (which stands a
    wall rack in the niche); the pictures of the offset wall, the link,
    the approval and
    the PDF (`public/tour`) are screenshots of that same shop, the one
    of the wall rack builder a screenshot of the builder itself, and
    the one of the floor zones a shop made for the picture (a raised
    back, a lowered corner, a walkway, a zone in tiles and a curved
    open front).
14. **Cloud drive** (signed in): **Plan underlay → From cloud drive…**
    is a shared place for store drawings (PDF, DWG, DXF, PNG/JPG/WebP,
    up to 50 MB each). Upload a drawing once, tagged with its shop, and
    everyone planning can search for it and **Use as plan** — it opens in
    the same page/crop or CAD dialog as a file from disk. Only the person
    who uploaded a drawing can delete it.

The library on the left starts folded: click a heading (Doors & windows,
Electrical, Racks, …) to unfold it; the planner remembers which are open.
Notes are placed with **+ Note** in the top bar. Hold **Shift** while
dragging a room corner to scale the whole room in proportion (the
opposite corner stays put; doors and windows keep their place along
their walls).

The plan autosaves in the browser. **File → Save file copy / Open file**
round-trip a file; **File → Export data** writes the plan plus derived
metrics for other tools.

### Shortcuts

| Action                              | Shortcut                 |
| ----------------------------------- | ------------------------ |
| Undo / redo                         | `Cmd/Ctrl + Z` / `Shift + Cmd/Ctrl + Z` |
| Rotate selected ±90°                | `R` / `Shift + R`        |
| Door: flip hinge / swing            | `R` / `Shift + R`        |
| Exact wall length while drawing     | type mm, then `Enter`    |
| Place without wall snapping         | hold `Alt`               |
| Duplicate selected                  | `Cmd/Ctrl + D`           |
| Move selected 10 mm / 100 mm (plan) | arrow keys / `Shift` + arrow keys |
| Group / ungroup selected            | `Cmd/Ctrl + G` / `Shift + Cmd/Ctrl + G` |
| Add to / take out of the selection  | `Shift` + click          |
| Select everything in a box          | `Shift` + drag on empty floor (plan and 3D) |
| Delete selected                     | `Delete` / `Backspace`   |
| Cancel tool / clear selection       | `Esc`                    |
| Finish drawing room                 | `Esc` (≥ 3 corners)      |
| Save project file                   | `Cmd/Ctrl + S`           |

## File formats

- **Save** (`*.sf.json`) — the raw `Project`, including the plan
  underlay as an embedded image, for round-tripping via **Load**.
- **Export** (`*.export.json`) — `ExportPayload`: the `Project` plus
  derived metrics (wall lengths, corner angles, area) and a timestamp.
- **Parts list** (`*-parts-list.csv`) — semicolon-separated with decimal
  commas, for Excel with Danish regional settings.
- **Order** (`*-order-<supplier>.pdf` / `.csv`) — the order for one
  supplier: its head, then a line per catalogue item (`src/lib/order.ts`,
  `src/lib/pdf/orderPdf.ts`).
- **PDF** (`*-plan.pdf`) — A3 landscape: cover (live 3D link + QR for
  cloud plans), concept and notes, 3D views, isometric, the plan at the
  largest standard scale that fits (a calibrated underlay is drawn
  faintly), wall elevations with heights and the measures along each
  wall (`src/lib/elevationDims.ts`), parts list, layout check.

Projects carry `schemaVersion`; `src/lib/schema.ts` validates and
upgrades older files.

## Catalog and 3D models

The SIS catalog lives in `src/lib/assetCatalog.ts` (dimensions, item
numbers, materials, weights, HS codes, hanger counts, mounting). The
models in `public/assets/3d/*.glb` are generated from those dimensions
by `node scripts/generate-assets.mjs`; replace any file with a real CAD
export to upgrade it.

Models are being rebuilt in **Blender** from the catalog renders and the
&elements parts list (profiles, plate thicknesses, materials). Each one is
a script in `scripts/blender/`; build them with Blender as a Python module
(Python 3.11):

    pip install bpy==4.5.14
    python scripts/blender/build.py            # all Blender models → public/assets/3d
    python scripts/blender/build.py --blend    # also .blend files to edit by hand
    python scripts/blender/build.py --preview DIR   # plus a Cycles still per model
    python scripts/blender/build.py --thumbs   # plus the library picture → public/assets/thumbs
    python scripts/blender/build.py --plan     # plus the top view for the 2D plan → src/lib/planShapes.json (pip install shapely)

`scripts/generate-assets.mjs` skips every item that has a Blender script.

The materials are set in one place, `scripts/blender/common.py`, as the
colours read on screen: brushed steel for the frames, brushed stainless
steel laminate for shelves and the Volume Table, oiled oak, and the
lacquer of the Iconic Table and Podium in NCS S 2010-G20Y at gloss 80.
A metal shows only what it reflects, so the 3D view gives the shop
surroundings to reflect (`Lights.tsx`: a room of light with lamp panels
in its ceiling, which is also the fill light), and the library pictures
are rendered under a bright sky for the same reason. A machine that
draws 3D in software (a remote desktop, a test runner) would take more
than twice as long over every picture with them: there the shop is lit
plainly, as before, and the metals are toned down to show their colour
(`surroundings.ts`). After changing a material, build the models again
and run `npm run models:compress`.

Where the supplier's STEP file exists, the model *is* the STEP: it is
converted with OpenCascade (`scripts/blender/step-to-obj.mjs`, needs
`occt-import-js`) and imported into Blender (`step_models.py`), which
drops bolts and felt pads, merges flat faces and smooths rounded edges.
Variants are derived from it: the 700 racks are the 1400 rack with its
rails 510 mm shorter, the H1700 racks have their posts 200 mm longer, and
the short oak podium is the tall one at 400 mm.

Done so far:
- From STEP: Floor Rack 1400 / 700 / 1400 H1700 / 700 H1700, Tall and
  Short Oak Podium; the three jeans racks are the STEP rack frame with
  shelf sections added
- Modelled (`wall_units.py`, one shared frame with shelves, hanging
  rails, beams, mirror box, jeans unit or screen): all ten wall units
- Modelled after photos, with no drawing yet: the wall screens in a
  steel frame (`wall_screens.py`: an upright 16:9 panel of 55", 65" or
  75" in a 40 mm surround, 90 mm deep) and the front hang
  (`front_hang.py`: a 320 mm arm hooked over the sidehang bar). Their
  sizes, the screens' hanging height and the hole the front hang goes
  in (`src/lib/accessories.ts`) are to be checked against the real
  parts
- Tables: the Iconic Table is its STEP top (the file holds only the top)
  on a cylindrical foot; the Volume Table is modelled from the render and
  the quote (`tables.py`)
- Everything else (`small_items.py`): Iconic Podium, the three logos
  (lettering scaled to 1200 × 225 mm; Corona with a warm halo, LED lit),
  the three signs, leather and oak trays, the accessories rack and the
  carpet
- Mannequins (`mannequins.py`): long torso forms built to ordinary body
  measures (there is no drawing of them): a linen body with chest, waist,
  hips and seat, legs apart to mid-thigh, jointed oak arms with hands, an
  oak neck cap, on a steel pole and base

Every catalog item now has a Blender model; `generate-assets.mjs` only
fills in for new catalog items until they get one.

## Design language

Calm, architectural, precise: warm off-white walls (NCS S 1005-G30Y
inspired), a muted sage accent (NCS S 2010-G20Y inspired) and charcoal
ink for lines and text.
