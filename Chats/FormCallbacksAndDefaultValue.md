# Form callbacks that reach the host, and `value` as the default

Gaps 5 and 8 from tree-mui's [Chats/TextField.md](../../../../custom-elements/tree-mui/Chats/TextField.md#gaps-found-in-the-libraries), and the question of whether tree-mui's `NativeControlFaceUp` should become part of face-up.

Validity mirroring (gap 7) has its own chat: [ValidityMirroring.md](./ValidityMirroring.md).

---

## Bruce's Ask

(From tree-mui's TextField chat.)

> 5. face-up's form callbacks don't touch the host. `formResetCallback` clears face-up's copy of the value but leaves the host `value` and the visible text, so the form then submits nothing. `formDisabledCallback` isn't exposed, so the inner control stays editable in a disabled `<fieldset>`. `formStateRestoreCallback` doesn't update the host.

> I think this sounds like some hooks are missing in face-up? If so, can you add a chat for this change?

> 8. face-up's `value` is a source of truth, so typing rewrites the `value` attribute. For native inputs, the attribute is the default value.

> Is this something that could be addressed more elegantly in face-up? Similar to 5 I guess.
>
> Given 5 and 8, should we formally add a NativeControlFaceUp to el-maker? Or can it be worked into face-up?

## Claude's Proposal

**Status:** proposal only. Nothing in the repo has been changed.

### Short answers

- **5: yes, a missing piece in face-up.** The form callbacks update face-up's private copy of the state, but nothing on the host.
- **8: yes, and it's the same fix.** If face-up stops reflecting `value` into the attribute, the attribute *is* the default value, as on a native `<input>`. A form reset can then read it, with nothing to capture in advance.
- **NativeControlFaceUp: work it into face-up,** as opt-in `customData`. I'd rather not add a second form feature to el-maker. Details at the end.

### The bug, measured outside tree-mui

scratch-box has the same problem today. Both of its demos, in Chromium, with el-maker 0.0.30: check the third box, then `form.reset()`:

| | `host.value` | The checkbox | Form data |
|---|---|---|---|
| At load | `false` | unchecked | `createDemo=false&exercise=false` |
| After checking the third box | `true` | checked | `createDemo=false&exercise=true` |
| After `form.reset()` | **`true`** | **checked** | **(empty)** |

So after a reset, the box still shows checked, and **every** scratch-box drops out of the form: face-up set its own value to `null`, but the host, which is where the value lives, never heard about it.

### Why it happens

When face-up is used with roundabout (`integrateWithRoundabout`, or the element's own merges, as in scratch-box's `features.mjs`), the data flows one way:

```
host.value  ──merge──▶  faceUp.value  ──▶  ElementInternals.setFormValue()
```

The host's property is the source. But the form callbacks write to the *end* of that chain:

| Callback | face-up does today | So |
|---|---|---|
| `formResetCallback()` | `faceUp.value = null` | The host still has the old value, and shows it; the form gets nothing |
| `formStateRestoreCallback(state)` | `faceUp.value = state` | The host doesn't show the restored value |
| `formDisabledCallback(disabled)` | Keeps it privately | Nothing outside face-up can see it, so the element can't disable its inner control |

### The proposal

#### Part 1: the callbacks change the host (gap 5)

Write to the **host**, and let the existing merges carry the value back to face-up, as for any other change:

| Callback | New behavior |
|---|---|
| `formResetCallback()` | `host.value = <the default value>` (Part 2). Also clears `state` and `validationMessage`, as now |
| `formStateRestoreCallback(state, mode)` | `host.value = state` |
| `formDisabledCallback(disabled)` | `host.formDisabled = disabled`, for the element's merges to use (e.g. OR it with `disabled` on the inner control) |

face-up keeps updating its own copy as well, so an element that doesn't forward `host.value` to face-up behaves as before. When the host has no `value` property, face-up doesn't create one.

**`formDisabled`:** a host property, since an element can't otherwise tell that an ancestor `<fieldset>` disabled it. The host already matches `:disabled` in CSS (the browser handles that), so this is only for merges. tree-mui's `NativeControlFaceUp` uses this name.

#### Part 2: the `value` attribute is the default (gap 8)

Today `integrateWithRoundabout` suggests `value` with `sourceOfTruth: true`. So typing writes the current value back into the `value` attribute, and the default is lost. tree-mui works around it by reading the attribute when face-up is created, before anyone types.

**Change it to how native inputs work:**

| | Today | Proposed |
|---|---|---|
| The `value` attribute | Mirrors the current value | The **default** value: it sets the initial value, and isn't changed by typing |
| Setting the attribute later | Sets the value | Sets the default. Like native inputs, it also changes the current value as long as the user hasn't edited it (optional; see question 3) |
| `form.reset()` | Value becomes `null` | Value becomes the attribute's value, read at that moment |
| `host.defaultValue` | Doesn't exist | Optional: reads and writes the `value` attribute, as on `<input>` (see question 2) |

In `integrateWithRoundabout.js`, that's `_value: { valIfNull: null }`, without `sourceOfTruth`, and `formResetCallback` reads `host.getAttribute('value')`. No value has to be captured ahead of time, and the default stays correct if the server or a script changes the attribute later.

**Compatibility:** anything that relied on the `value` attribute tracking the current value would change. That includes CSS such as `[value=true]`. I found no such selector in scratch-box or tree-mui, but it's the main thing to check in other users. scratch-box's `value` is a boolean (checked), so its attribute would stay as the server wrote it.

### Should NativeControlFaceUp become part of el-maker?

[tree-mui's NativeControlFaceUp](../../../../custom-elements/tree-mui/shared/NativeControlFaceUp.js) does five things:

| # | What | Belongs in |
|---|---|---|
| 1 | `host.value` updated synchronously on `input` (roundabout's event compacts run after an `await`, gap 4) | face-up, opt-in (below) |
| 2 | `change` re-dispatched from the host (native `change` isn't composed, gap 6) | face-up, opt-in |
| 3 | Reset restores the default value | face-up: Part 1 + Part 2 |
| 4 | A restored value reaches the host | face-up: Part 1 |
| 5 | `host.formDisabled` | face-up: Part 1 |

3–5 are generic (any form-associated element has the problem, scratch-box included), so they belong in face-up itself. 1 and 2 only matter when the value comes from a native control in the shadow root. I'd add those as **one opt-in option**, naming that control:

```JSON
"faceUp": {
    "customData": {
        "integrateWithRoundabout": true,
        "control": "input, textarea"
    }
}
```

`control` is a selector, run in the host's shadow root. With it, face-up:
- sets `host.value` from the control on `input`, in a capture listener on the host, so it happens before the host's own `input` listeners;
- re-dispatches `change` from the host;
- mirrors the control's validity ([ValidityMirroring.md](./ValidityMirroring.md));
- anchors validation messages at the control.

**Why not a separate `nativeControlFaceUp` feature in el-maker:**
- Two features would both handle the form callbacks and `ElementInternals`, and would have to agree on who does what.
- The catalog subclass would need the `onAssigned` redeclaration (gap 3) just to work.
- What makes it "native control" is one setting, not a different kind of element.

With Parts 1 and 2 and `control`, tree-mui's `NativeControlFaceUp.js` would be deleted, and `tm-text-field` would use the catalog `faceUp`.

### Suggested tests

In face-up's `tests/`, with an element using `integrateWithRoundabout`:

- Reset after editing: `host.value` returns to the `value` attribute (or `null` without one), and the form data matches what's shown.
- Typing doesn't change the `value` attribute.
- `formStateRestoreCallback` updates `host.value`.
- A disabled ancestor `<fieldset>` sets `host.formDisabled`; enabling it clears it.
- With `control`: `host.value` is already updated in the host's own `input` listener; `change` reaches the host once.
- An element without `integrateWithRoundabout` behaves as today.

And scratch-box's demos as a regression check: after `form.reset()`, the boxes are unchecked and are in the form data again.

### Questions

1. Parts 1 and 2: should they always apply, or only with `integrateWithRoundabout`? I'd say always: scratch-box's `features.mjs` forwards `value` with its own merges, without `integrateWithRoundabout`, and has the same bug.
2. Should face-up also give the host a `defaultValue` property, as native inputs have?
3. Setting the `value` attribute after the user has edited: leave the current value alone (as native inputs do), or always copy it?
4. Is `control` a good name for the option, or would you prefer something like `nativeControl`?

## Bruce's Response I

> 1. Parts 1 and 2: should they always apply

Yes

> 2. Should face-up also give the host a `defaultValue` property, as native inputs have?

Yes

> 3. Setting the `value` attribute after the user has edited: leave the current value alone (as native inputs do), or always copy it?

The former, lke native inputs do

> 4. Is `control` a good name for the option, or would you prefer something like `nativeControl`?

`control` seems fine.

Please add your implementation notest below.

## Claude's Implementation Notes

**Status:** implemented in `el-maker/face-up` (and its `types` submodule), and tested in Chromium. **Nothing is committed.** No other repo was changed. Validity mirroring is **not** included: [ValidityMirroring.md](./ValidityMirroring.md) still has open questions.

### What changed

| File | Change |
|---|---|
| [FaceUp.js](../FaceUp.js) | Parts 1 and 2 (always on), `host.defaultValue`, and the `control` option |
| [integrateWithRoundabout.js](../integrateWithRoundabout.js), [RAConfig.mjs](../RAConfig.mjs) | `_value` loses `sourceOfTruth: true`, and keeps `valIfNull: null` |
| [types/face-up/types.d.ts](../types/face-up/types.d.ts) | `control?: string` on `CustomData`, and a new `FaceUpHostProps` (`defaultValue`, `formDisabled`). In the `types` submodule. |
| [README.md](../README.md) | New sections: "The default value", "Host properties" and "`control`". The callbacks table and the `faceUpWithAttrs` note are updated. |
| [tests/test2.html](../tests/test2.html) | New: 26 checks |

### Part 1: the callbacks change the host

All three go through one helper, `#applyValue`. If the host has a `value` property, the helper sets `host.value`, and the host's merges carry it back to face-up. It also always sets face-up's own copy, so an element that doesn't forward `value` still works. face-up never creates `host.value`. A `File` or `FormData` value is kept only in face-up's copy.

| Callback | Now |
|---|---|
| `formResetCallback()` | Clears `state` and `validationMessage`, then sets the value to `host.getAttribute('value')`, read at that moment (`null` if there's no attribute) |
| `formStateRestoreCallback(state, mode)` | Sets the value to `state`. **This is a change:** it now applies for `autocomplete` as well as `restore`. `state` is still only stored for `restore`. |
| `formDisabledCallback(disabled)` | Sets face-up's `disabled`, as before, and `host.formDisabled` |

**Another change:** a reset now runs face-up's normal validation instead of clearing validity. So a `required` field that resets to empty is `valueMissing`, as a native input is.

### Part 2: the `value` attribute is the default

- **No `sourceOfTruth` for `value`.** roundabout's `withAttrs` still reads the attribute for the initial value, but `value` is no longer added to `observedAttributes`, so truth-sourcer doesn't write typing back into it.
- **`host.defaultValue`** (question 2): `onAssigned` defines it on the prototype, unless the class already has a `defaultValue`. It reads and writes the `value` attribute, and `null` removes the attribute.
  - **Difference from `<input>`:** it returns `null`, not `''`, when there's no attribute. A FACE with value `null` is left out of the form data, and that's what a reset should give.
- **A later attribute change** (question 3, like native): the value follows the new attribute only while it still equals the *old* attribute value. face-up has no separate "dirty" flag, because the value can reach it through asynchronous merges.
  - **Difference from native:** if the user edits and then types the default back exactly, it counts as unedited.
- **How face-up notices attribute changes:**
  - `host.defaultValue = x` applies at once.
  - A plain `setAttribute('value', …)` applies a moment later, when face-up's `MutationObserver` runs.
  - I used an observer instead of `observedAttributes` because truth-sourcer reflects **every** observed attribute, which would bring back the problem Part 2 removes.

### `control` (question 4)

`customData.control` is a selector, run in the host's shadow root. The shadow root is taken from `internals.shadowRoot`, falling back to `host.shadowRoot`, so closed roots work.

- **`input`** from a matching control sets the value synchronously. The listener is on the **shadow root**, not on the host as the proposal said. That's because `composedPath()` hides nodes inside a closed shadow root, so a listener on the host couldn't tell where the event came from. The shadow root comes before the host on the event's path, so the host's own `input` listeners still see the new value. test2 checks this.
- **`change`** from a matching control is re-dispatched from the host, as `bubbles: true`. Composed `change` events are left alone.
- **The anchor:** validation messages are anchored at the first matching control, or at the host if there is none.
- **Listener timing:** the listeners are added when face-up is created, and again in `connectedCallback` and a microtask after it, in case the shadow root is attached later (by templateMaker, for example). They're added once per root. el-maker already forwards `connectedCallback` to face-up.

### Tests

I ran the tests in headless Chromium with Playwright, against `npm run serve`.

- **[tests/test2.html](../tests/test2.html): 26/26 pass.** The host has a closed shadow root with an `<input>`, and `control: "input"`. Covered:
  - `host.value` is already updated in the host's own `input` listener.
  - Typing doesn't change the `value` attribute.
  - `change` reaches the host once.
  - A reset goes back to the attribute, or to `null` without one. The inner input shows the reset value, and the form data matches.
  - A reset of an empty `required` field gives `valueMissing`.
  - On a host with no `value` property, a reset uses face-up's copy.
  - A changed attribute is followed while the value is unedited and ignored after an edit, both through `setAttribute` and through `defaultValue`.
  - Restore and autocomplete update `host.value`.
  - A disabled `<fieldset>` sets and clears `host.formDisabled`.
- **test1.html** still loads with no errors. It has no assertions.
- **scratch-box Demo1, end to end.** I served scratch-box as it is and had Playwright substitute the working-copy `FaceUp.js` and `integrateWithRoundabout.js` for the published ones. Then I enabled the fieldset, checked the third box and called `form.reset()`:

| | `host.value` after reset | Box shown | Form data after reset |
|---|---|---|---|
| Published face-up | `[false, false, true]` | still checked | (empty) |
| Working copy | `[null, null, null]` | unchecked | (empty) |

So what's shown and the host's value now agree after a reset. But the form data is still empty, whereas at load it was `createDemo=false&exercise=false`. This is **not** the full fix the proposal predicted for scratch-box.

The reason: scratch-box's value is a boolean, copied by soak-up from a checkbox's `checked`, and it has no `value` attribute, so the default is `null`. For a checkbox-like element, the right default is something like a `checked` attribute, not `value`. A native unchecked checkbox isn't in the form data either, so whether scratch-box should submit `false` at all is scratch-box's own decision. If it should, it needs either a `value` attribute or its own way to reset. I didn't change scratch-box.

### Not done yet

1. **Commit and publish:** the `types` submodule, then face-up, then a bump in el-maker, then a new el-maker on npm.
2. **tree-mui:** once el-maker is published, use the catalog `faceUp` with `"control": "input, textarea"` and delete `shared/NativeControlFaceUp.js`. Until then, both would set `host.value` on `input`, which is harmless (the same value twice). The "two controls, one shown" point in ValidityMirroring.md also affects the anchor: `input, textarea` anchors at whichever comes first.
3. **Other users of `value` as a source of truth:** anything that relied on the `value` attribute tracking the current value changes, including CSS like `[value=…]`. As in the proposal, I found no such selector in scratch-box or tree-mui.
4. **Validity mirroring:** waiting for answers in ValidityMirroring.md. The `control` selector and the anchor are ready for it.

