# `required` before the control catches up

Item 1 of "Remaining items" in tree-mui's [Chats/TextField.md](../../../../custom-elements/tree-mui/Chats/TextField.md#remaining-items-worth-fixing-before-the-next-component).

Related: [ValidityMirroring.md](./ValidityMirroring.md), which introduced the precedence this changes.

---

## Bruce's Ask

(From tree-mui's TextField chat.)

> 1. **face-up: keep its own `required` check when `control` is set** (race 2 above)
>
> Please create a chat item for this in face-up.

## Claude's Proposal

**Status:** proposal only. Nothing in the repo has been changed.

### The race, as measured in tree-mui

`<tm-text-field required>` in a form, inside an SSR test that checks validity right after hydration. When the tests ran several times in parallel, `form.checkValidity()` was sometimes `true` for a moment.

The order of events in that moment:

1. The element is defined. face-up is created and finds the control (`.control[data-active]`).
2. face-up validates. The control is valid, because **it doesn't have `required` yet**, so the host is valid.
3. A merge forwards `required` to the `<input>` and `<textarea>`. The `revalidate` merge runs, face-up reads `valueMissing`, and the host becomes invalid.

Step 3 is a microtask or two later. Under load it's later still. tree-mui works around it with `expect.poll`, but a page script that checks validity right after `whenDefined` can see the wrong answer too.

The same window opens the other way when `required` is **removed** at run time. face-up hears about it first (through its own `required` merge), but the control still has `required` until the forwarding merge runs.

### Why it happens

[ValidityMirroring.md](./ValidityMirroring.md) made the control's validity win over face-up's own `required` check when `control` is set ([FaceUp.js `#validateInternal`](../FaceUp.js)):

```js
} else if (control && control.validity) {
    // control's flags only; this.#required is ignored
} else if (this.#required && (this.#value === null || this.#value === '')) {
```

That's right once the element has forwarded `required`. It's wrong for the moment before.

### The proposal

**When face-up's `required` and the control's `required` disagree, face-up's wins for `valueMissing`.** All the other flags still come from the control.

```js
} else if (control && control.validity) {
    if (!control.willValidate) {
        this.#internals.setValidity({});
    } else {
        const flags = {};
        for (const key of VALIDITY_FLAGS) if (control.validity[key]) flags[key] = true;
        let message = control.validationMessage;
        // The control may not have caught up with `required` yet
        if (this.#required !== !!control.required) {
            const empty = this.#value === null || this.#value === '';
            if (this.#required && empty) {
                flags.valueMissing = true;
                message ||= 'Please fill out this field.';
            } else {
                delete flags.valueMissing;
                if (Object.keys(flags).length === 0) message = '';
            }
        }
        if (Object.keys(flags).length) this.#internals.setValidity(flags, message, control);
        else this.#internals.setValidity({});
    }
}
```

- **Once the two agree,** it's the same as today: the control reports, and its message and its `readonly` rules are the browser's.
- **While they disagree,** face-up answers for `valueMissing` only, as it would without `control`.
- **When the control catches up,** the element's `revalidate` merge (which tree-mui already has for `required`) hands back to the control.

### Smaller points

- **The message.** While face-up decides, the message is face-up's English "Please fill out this field.", not the browser's localized one. It's only for that moment, and it's what face-up says without `control` today.
- **`readonly`.** A native `readonly` input is barred from validation, so `required readonly` and empty is valid. face-up doesn't know `readOnly`, so during the window it reports `valueMissing`. That's harmless, since the next `revalidate` corrects it, but worth knowing.
- **When face-up hears about `required`.** Through integrateWithRoundabout's merge `?.faceUp?.required`. If that merge also lands after step 2, the window is still open. Seeding `#required` from the host in the constructor would close that too: `initVals.required ?? host.required`. With truth-sourcer's `booleanAttributes`, `host.required` is already correct by then.

### Alternatives

1. **Read `host.required` directly** instead of a copy kept by a merge. That's simpler, but face-up doesn't read host properties anywhere else, and the element may not have a `required` property.
2. **Leave face-up alone.** The element forwards `required` synchronously, in its own constructor, before face-up is created. That isn't possible with merges today, and the element would need roundabout to apply attribute values synchronously, which is [item 2](../../../../roundabout/Chats/SyncInitialValues.md). Even then, run-time changes keep a short window.

I'd do the proposal, plus the constructor seed.

### Suggested tests

In face-up's `tests/test3.html`, with `control` set:

- `required` set on face-up but not on the inner input: the host is invalid with `valueMissing`. Set `required` on the input and call `revalidate()`: still invalid, now with the browser's message.
- `required` removed from face-up while the input still has it: the host is valid.
- `required` on both, a value typed: valid.
- `type=email` with a bad value and `required` only on face-up: both `typeMismatch` and the control's message are kept, and `valueMissing` is only set when empty.

In tree-mui, the `expect.poll` in `tests/text-field-ssr.spec.mjs` can go back to a plain check, and run with `--repeat-each` to confirm.

### Questions

1. Should face-up's `required` win while the two disagree, as proposed?
2. Seed `#required` from `host.required` in the constructor?

## Bruce's Response I

> 1. Should face-up's `required` win while the two disagree, as proposed?

Sounds good.

> 2. Seed `#required` from `host.required` in the constructor?

Sounds good.

Please add your implementation notes below.

## Claude's Implementation Notes

**Status:** implemented in `el-maker/face-up`, on top of the unpublished FormCallbacksAndDefaultValue.md and ValidityMirroring.md work, and tested in Chromium. **Nothing is committed.** tree-mui wasn't changed.

### What changed

| File | Change |
|---|---|
| [FaceUp.js](../FaceUp.js) | With `control`, face-up's `required` decides `valueMissing` while it and the control disagree. `#required` is seeded from `host.required`. |
| [README.md](../README.md) | The precedence table in "Validity mirroring" explains both |
| [tests/test3.html](../tests/test3.html) | 16 new checks replace the old "required via the control" check, which set `required` only on the input (42 in all) |
| [tests/test2.html](../tests/test2.html) | The "required after reset" check now sets `required` on both sides |

### 1. face-up's `required` wins while the two disagree

In `#validateInternal`, the flags are first copied from the control, as before. Then, if `this.#required !== !!control.required`:

- face-up's `required` is set and the value is empty: `valueMissing` is added, with the control's message if it has one, or else face-up's "Please fill out this field.".
- Otherwise, the control's `valueMissing` is dropped. If it was the only flag, the message is cleared and the host is valid.

Once the two agree, it's the same as before: the control reports, with the browser's message. A disabled control (`willValidate` false) is still never invalid, before or after this check. This is as proposed.

**Two small additions:**

- **`REQUIRED_MESSAGE` and `#isEmpty()`.** Both paths (with and without `control`) share the message and the empty test. `#isEmpty()` also counts `undefined` as empty. Before, only `null` and `''` did, so a `required` face-up whose value was explicitly set to `undefined` was valid. Now it's `valueMissing`. face-up starts at `null`, so this only matters if something assigns `undefined`.
- **Fallback message.** If flags remain but the control's message is empty, face-up's message is used, so `setValidity` never gets flags with an empty message, which it would reject.

**What the user sees during the window:**

- When face-up adds `valueMissing`, the message is face-up's English one until the control catches up. test3 checks that it switches to the browser's message after `revalidate()`.
- A `required readonly` field is reported as `valueMissing` in that window, as the proposal said.

### 2. The seed from `host.required`

At the end of the constructor's `initVals` handling: if `initVals.required` wasn't given and `host.required` is a boolean, `#required` starts from it. A host with no `required` property, or a non-boolean one, is left at `false`. So face-up's very first validation already knows `required`. With truth-sourcer's `booleanAttributes`, an el-maker element's `host.required` is correct by the time face-up is created, so the race described above closes at its start.

### Why existing checks changed

Two checks (test2's "required after reset", and test3's old "required via the control") set `required` only on the inner input, not on face-up. Under the new rule, that's a disagreement, and face-up (`false`) wins, so the host was valid. A real element forwards `required` to both, so the checks now set both, as the element would.

### Tests

I ran the tests in headless Chromium with Playwright, against `npm run serve`. test1 loads with no errors, **test2 passes 26/26, and test3 passes 42/42.** The new checks follow the proposal's list:

- **Seed:**
  - A host with `required` already `true` (`seed-field`) gives face-up `required: true`, and its form is invalid right after `whenDefined`, although the control has no `required`.
  - A host without a `required` property stays `false`.
- **`required` on face-up only, empty:** `valueMissing`, with face-up's message. Once the control has `required` too and `revalidate()` runs, it's still `valueMissing`, now with the browser's message.
- **`required` removed from face-up while the control still has it:** valid, and still valid once the control catches up.
- **`required` on both, a value typed:** valid. Empty: `valueMissing`, with the browser's message.
- **`type=email`, a bad value, `required` on face-up only:** `typeMismatch` with the control's message, and no `valueMissing`, because the value isn't empty. Emptying the value gives `valueMissing`.

### Not done yet

1. **Commit and publish,** together with the two earlier face-up chats.
2. **tree-mui:** once it uses the new el-maker, change the `expect.poll` in `tests/text-field-ssr.spec.mjs` back to a plain check, and run it with `--repeat-each` to confirm the race is gone.


