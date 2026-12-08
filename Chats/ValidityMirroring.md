# Mirroring an inner control's validity

Gap 7 from tree-mui's [Chats/TextField.md](../../../../custom-elements/tree-mui/Chats/TextField.md#gaps-found-in-the-libraries).

Related: [FormCallbacksAndDefaultValue.md](./FormCallbacksAndDefaultValue.md), which proposes the `control` option this builds on.

---

## Bruce's Ask

(From tree-mui's TextField chat.)

> While we are at it, can you also add a chat for:
>
> 7. face-up can't mirror the inner control's validity. It only knows `required` and `validationMessage`, so `type=email` with a bad address, `pattern`, and `minlength` aren't reported to the form. (MUI doesn't validate either, but native-like behavior would be nice.) It would need a face-up option such as `validityFrom: <element ref>`.

## Claude's Proposal

**Status:** proposal only. Nothing in the repo has been changed.

### The gap, measured

A `<tm-text-field type=email>` in a form, with `not-an-email` typed in (Chromium, el-maker 0.0.30):

| | Valid? |
|---|---|
| The `<input type=email>` inside it | **No**: "Please include an '@' in the email address…" |
| The `tm-text-field` itself (`:valid`) | Yes |
| `form.checkValidity()` | **Yes**, so the form submits |

The browser already knows the field is invalid, but only inside the shadow root. face-up builds the host's validity itself, from `required` and `validationMessage` only (`#validateInternal`), so anything else the inner control checks never reaches the form: `type=email` and `type=url`, `pattern`, `minlength` / `maxlength`, `min` / `max` / `step`, and `badInput` (unparseable input in `type=number`).

### The proposal

With the `control` option from FormCallbacksAndDefaultValue.md, face-up copies the inner control's validity to the host:

```JSON
"faceUp": {
    "customData": {
        "control": "input, textarea"
    }
}
```

Each time it validates, face-up does:

```js
const control = host.shadowRoot?.querySelector(controlSelector);
if (control && !control.validity.valid) {
    const flags = {};
    for (const key of FLAGS) if (control.validity[key]) flags[key] = true;   // valueMissing, typeMismatch, patternMismatch, …
    internals.setValidity(flags, control.validationMessage, control);
} else {
    internals.setValidity({});
}
```

- **Every flag and the browser's own message** are copied, in the user's language, as the browser words them.
- **The anchor is the control,** so `reportValidity()` and form submission point the message bubble at the input, not at the host's edge.
- **`:invalid`, `:user-invalid`, `checkValidity()` and blocked submission** then work on the host as they do on a native input.

`FLAGS` is the fixed list of `ValidityState` keys: `valueMissing`, `typeMismatch`, `patternMismatch`, `tooLong`, `tooShort`, `rangeUnderflow`, `rangeOverflow`, `stepMismatch`, `badInput`, `customError`.

### Precedence

| Source | Wins when |
|---|---|
| The host's `validationMessage` (author's custom error) | Always first, as now (`customError`) |
| The control's validity | Otherwise, when `control` is set |
| face-up's own `required` check | Only without `control`. With it, the element forwards `required` to the control, which then reports `valueMissing` itself |

So with `control`, face-up stops second-guessing the native control, and only adds the author's custom message on top.

### When to validate

| Trigger | Why |
|---|---|
| `value` changes (the setter) | Already validates today |
| `input` and `change` from the control | Covers typing, including `badInput`, which changes without the value changing |
| A new `revalidate()` method | For when a constraint changes without the value changing: e.g. `pattern`, `min` or `type` set later, which the element forwards to its control through a merge. The merge calls `?.faceUp?.revalidate|` after forwarding |

I'd use an explicit `revalidate()` rather than a `MutationObserver` on the control's attributes: it's cheaper, and the element knows exactly when it changes a constraint.

### Things to know

- **`tooShort` / `tooLong` only appear after the user edits,** natively. Mirroring keeps that.
- **A disabled control is never invalid** (`willValidate` is false). That matches native behavior, since the host is disabled too.
- **Two controls, one shown.** `tm-text-field` keeps an `<input>` and a `<textarea>` in sync and shows one with CSS (`multiline`). A selector can't tell which is displayed, and a `<textarea>` has no `type=email`. So the element needs to mark the active one, for example by giving it a part or attribute, with `control: "[data-active]"`. That's an element concern, but worth settling before Select, which has the same shape.
- **MUI doesn't do this.** Its `TextField` leaves validation to the app. This gives native-like behavior, and changes nothing for fields that have no constraints.

### Alternative: `validityFrom` as a path

The gap's original wording suggested `validityFrom: <element ref>`, such as a view-model property holding the control, set by the element's merges (`'?.faceUp?.validityFrom': '?.inputEl'`). That works too, and handles "which control is active" in the element's own logic. A selector is simpler for the common case. Both could be supported: `control` as a selector, or the property set at runtime.

### Suggested tests

In face-up's `tests/`, with a shadow root holding `<input>`:

- `type=email` with a bad value: the host is `:invalid`, `form.checkValidity()` is `false`, the message is the browser's.
- `pattern`, `minlength` (after an edit), `min` / `max`.
- A `validationMessage` on the host wins over the control's state.
- `revalidate()` after changing `pattern` on the control without changing the value.
- A disabled control isn't reported as invalid.
- Without `control`: behavior as today.

In tree-mui, the email field of the demo, through `reportValidity()`: the bubble is anchored at the input.

### Questions

1. `control` as a selector (as proposed), `validityFrom` as a runtime reference, or both?
2. An explicit `revalidate()` method for constraint changes, or watch the control's attributes?
3. Should this land together with FormCallbacksAndDefaultValue.md (they share `control`), or after it?

> 1. `control` as a selector (as proposed)

Let's stick with that for now.

> 2. An explicit `revalidate()` method for constraint changes

Yes

> 3. Should this land together with FormCallbacksAndDefaultValue.md (they share `control`), or after it?

Already done but not published yet.

Please add implementation notes below.

## Claude's Implementation Notes

**Status:** implemented in `el-maker/face-up`, on top of the unpublished FormCallbacksAndDefaultValue.md work, and tested in Chromium. **Nothing is committed.** No other repo was changed.

### What changed

| File | Change |
|---|---|
| [FaceUp.js](../FaceUp.js) | Mirroring in `#validateInternal`, a new `revalidate()`, and validation on the control's `change` |
| [README.md](../README.md) | A "Validity mirroring" section, and `revalidate()` in the methods table |
| [types/face-up/types.d.ts](../types/face-up/types.d.ts) | The `control` doc mentions mirroring and `revalidate()` (in the `types` submodule) |
| [tests/test3.html](../tests/test3.html) | New: 27 checks |
| [tests/test2.html](../tests/test2.html) | One check now sets `required` on the inner input (see below) |

### How it works

`#validateInternal` follows the precedence in the proposal:

1. **The author's `validationMessage`** wins, as before (`customError`). It's anchored at the control if there is one.
2. **With `control`, if the control is found:**
   - If the control is invalid and `willValidate`, every set `ValidityState` flag is copied, together with the control's `validationMessage`, and anchored at the control.
   - Otherwise the host's validity is cleared. A disabled control has `willValidate` false, so it's never reported as invalid.
3. **Otherwise, face-up's own `required` check.** This also covers `control` being set but not found yet, for example before the shadow root exists.

**When validation runs:**

- On every `value` set, as before.
- On `input` from the control, through the value update.
- On `change` from the control. Validation now runs before the check for a composed event, so a composed `change` revalidates too, but it still isn't re-dispatched.
- When `revalidate()` is called.

**One addition to the proposal:** with `control`, a `value` set also queues one more validation for the next microtask. Several sets in a row share it. The element's merges may forward a value set by script to face-up before they forward it to the control, and the extra pass makes sure face-up reads the control's validity after the control has the new value. test3 checks this order. If roundabout spreads those merges over more than one microtask, the element should call `revalidate()` after forwarding the value. I couldn't measure that here.

### `revalidate()` in a merge

assign-gingerly calls a method through `|` only if the method is listed in `withMethods`. So the element needs that as well as the merge:

```JSON
"assignOptions": { "withMethods": ["revalidate"] },
"merges": [{
    "ifKeyIn": ["pattern"],
    "assign": {
        "?.shadowRoot?.🔍?.input?.pattern": "?.pattern",
        "?.faceUp?.revalidate|": "?.pattern"
    }
}]
```

On the last segment, `|` ignores the right-hand side. I took this from assign-gingerly's README and **didn't run it through roundabout.** In particular, I didn't check that roundabout passes `withMethods` from `assignOptions` through to assign-gingerly.

### A change for existing users of `control`

With `control`, face-up no longer runs its own `required` check. `required` has to be forwarded to the control, which then reports `valueMissing` with the browser's message. test2's "required after reset" check now sets `required` on the inner input for that reason. tree-mui already forwards `required` to its `<input>` / `<textarea>`.

### Tests

I ran the tests in headless Chromium with Playwright, against `npm run serve`. test1 loads with no errors, test2 passes 26/26, and **test3 passes 27/27**. test3 covers:

- With no constraints, the host is valid.
- **`type=email`:** the host is `:invalid`, `form.checkValidity()` is `false`, the flag is `typeMismatch`, and the message is the input's own. Fixing the value makes the host valid again.
- **Other constraints:** `pattern`, `max` (`rangeOverflow`), `min` (`rangeUnderflow`), and `required` on the control (`valueMissing`).
- **`minlength`:** after a script edit there's no `tooShort`, which matches native behavior. Simulated typing doesn't count as a user edit, so a real `tooShort` would need Playwright keyboard input. That isn't tested.
- **The author's `validationMessage`** wins: `customError`, with its own message and without the control's flag. Clearing it brings back the control's `typeMismatch`.
- **`revalidate()`:** after `pattern` changes, the host stays valid until `revalidate()` is called, and is invalid after.
- **`change`** from the control revalidates.
- **A disabled control** is never reported as invalid.
- **A value set by script** before the control has it is validated again once the control has it.
- **Without `control`**, the inner input's validity is ignored. face-up's own `required` check and message apply, as before.

Not tested: `badInput`, which can't be produced by a script, and where the message bubble is anchored, which is visual.

### Not done yet

1. **Commit and publish,** together with FormCallbacksAndDefaultValue.md: the `types` submodule, then face-up, then a bump in el-maker, then a new el-maker on npm.
2. **tree-mui:**
   - Mark the active control, since the `<input>` and `<textarea>` are both present. For example, use `control: "[data-active]"` and move the attribute when `multiline` changes.
   - Add `revalidate` merges for `type`, `pattern`, `min`, `max`, `step`, `minLength` and `maxLength`.
   - Run the demo's email-field check (`reportValidity()` bubble at the input).
