# Using the whiteboard

**English** · [Русский](guide.ru.md) · [Project overview](../README.md)

[Setup](../README.md#running-locally) · [Geometry](#geometry) · [Writing modes](#writing-modes) · [Saving and recovery](#saving-and-recovery)

## Interface language

Select **English** or **Русский** in the upper right of the sign-in screen. On the board, open **Settings → Interface language** in the lower left. The change takes effect immediately.

On first use, Trilk selects Russian for browsers set to Russian and English otherwise. The browser saves your choice for future visits. Other open tabs keep their own language.

New boards start with a title and sample content in the creator’s language. Switching languages leaves names, board content and other participants’ settings unchanged.

## Access

Open the room link, enter the shared password and select **Open board**. To invite someone, select **Share → Copy link**. Anyone in the room can edit or clear the board.

Select your avatar to change your name. On a shared device, select **Board menu → Sign out on this device** when you finish.

## Controls

The shortcuts use the English keyboard layout. The same keys also work with the Russian layout.

| Action | Control |
| --- | --- |
| Select an object | Press `V` or `D`, then click the object |
| Select several objects | Press `V` and drag from an empty area to enclose the objects completely |
| Pan | Press `H`, or drag while holding the space bar or the middle mouse button |
| Zoom | Hold `Ctrl` or `⌘` and scroll, or pinch with two fingers on a touchscreen |
| Pen, highlighter, eraser | `P`, `M`, `E` |
| Geometry, arrow, fill | `G`, `L`, `B` |
| Text, sticky note | `T`, `N` |
| Delete selection | `Delete` or `Backspace` |
| Cancel a construction or clear the selection | `Esc` |
| Undo | `Ctrl+Z` or `⌘Z` |
| Redo | `Ctrl+Y`, `Ctrl+Shift+Z` or `⇧⌘Z` |

Select **Fit board** in the lower right to show the entire drawing.

## Text and sticky notes

Press `T` for text or `N` for a sticky note, click the canvas and start typing. To edit an existing item, double-click it with the Select tool (`V`).

- Text wraps to fit the box. Press `Enter` to start a new line.
- Drag the left or right handle to change the width. The bottom handle sets the minimum height of a sticky note. The note grows as you type.
- Select text and choose **Bold** (`Ctrl+B`), **Italic** (`Ctrl+I`), or **Underline** (`Ctrl+U`). You can combine styles. With no selection, the style applies to what you type next.
- Press `Ctrl+A` inside the editor to select the entire text box or sticky note. On macOS, use `⌘` in place of `Ctrl`.
- Font size and alignment apply to the whole box. Use the color circle to change the text color or choose one of 18 sticky note backgrounds.

Click the check mark, click outside the box or press `Ctrl+Enter` (`⌘Enter` on macOS) to save. Press `Esc` to cancel. Other participants see your changes when you save.

## Geometry

Press `G` and open **Shapes**. Select a triangle and drag on the canvas to size it. You can also click three vertices for a free-form triangle or two opposite corners of the bounding box for the other triangle types.

For a polygon, select **By vertices** and click the first vertex again to close the shape. A polygon can have up to 12 vertices.

Open **Constructions**, choose a tool and select the reference points or objects.

| Construction | What to select |
| --- | --- |
| Median, altitude or angle bisector of a triangle | A vertex of the triangle |
| Triangle midsegment | The vertex shared by the two sides whose midpoints you want to connect |
| Centroid, orthocenter, incircle or circumcircle | A point inside the triangle |
| Angle or angle bisector | Three points, with the vertex second |
| Midpoint, length or perpendicular bisector | A segment, a side of a shape or two points |
| Parallel or perpendicular line | The reference line, segment or side, then a point on the new line |
| Intersection | Two lines, sides or circles |
| Tangent or chord | One point on the circle for a tangent, two for a chord |
| Radius or diameter | A circle, then a direction |

Drag a reference point to change the shape. Linked constructions update automatically. Deleting the shape also deletes its dependent constructions. Undo restores the whole group.

One grid square is one unit wide. Matching tick marks indicate equal lengths. Matching arcs indicate equal angles. A square marks a right angle.

To fill a region, press `B`, choose a color and opacity, then click inside a closed area. Construction lines and strokes divide the area into regions. Labels, tick marks and angle marks do not affect fill boundaries.

## Writing modes

Open **Writing modes** in the top toolbar. Both modes run in the browser and can be used together.

| Mode | Behavior |
| --- | --- |
| **Shape correction** | Draw a closed outline with one or more strokes. Lines straighten after a 0.9-second pause. |
| **Calligraphy** | Stroke width varies with the direction of the pen. |

Use **Undo** to restore the original strokes after shape correction.

## Images and export

Choose **Board menu → Insert image** and select up to 20 PNG, JPEG or WebP files. You can also drag files onto the canvas or paste an image with `Ctrl+V` or `⌘V`.

Select **Board menu → Export PNG**. The export includes the entire board except objects in the hidden reserve. The longer side is limited to 4,096 pixels.

## Saving and recovery

Wait for **All changes saved** before closing the tab. If the connection drops, leave the tab open. The browser retries when you reconnect.

If your session expires, sign in again in the same tab and confirm draft recovery. The browser can retry changes for up to 12 hours. If recovery fails, choose **Download drafts** to save unconfirmed changes as JSON. Reinsert any images that failed to upload.

While you type, the browser saves a local draft. If the tab closes unexpectedly, the last few keystrokes may be missing. After reopening the board in the same browser, select **Board menu → Drafts**. You can also find a draft there if the board was cleared, your session expired or someone else edited the same object. Select **Copy** or **Open as a copy**. Select **Done** or click outside the editor to share the copy. Press Escape to cancel. Delete the draft from your device once you no longer need it. Dismissing the warning keeps the draft.

### Recovering older objects

Open **Settings → Board buffer**. The default limit is 40,000 units. A stroke point or text character uses one unit. A shape or image uses 50. The board can display up to 800 objects at once.

When the buffer fills up, the oldest objects move to a hidden reserve. Raise the limit and select **Save limit**, or select **Restore from reserve** at the current limit. If there are 800 objects, make room first. A construction needs enough space for its dependencies too. Everyone in the room sees the result.

**The reserve holds 3,000 units.** When it fills up, the oldest entries are permanently deleted. An object larger than the entire reserve is lost as soon as it leaves the buffer. **Clear board** also empties the reserve.
