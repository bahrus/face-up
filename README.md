# face-up

**F**orm **A**ssociated **C**ustom **E**lement — **Up**lifted.

A Custom Element Feature that adds Form Associated behavior to a custom element via the [ElementInternals](https://developer.mozilla.org/en-US/docs/Web/API/ElementInternals) API.

## What it does

`FaceUp` enables any custom element to fully participate in HTML forms — matching the capabilities described in [More Capable Form Controls](https://web.dev/articles/more-capable-form-controls):

- **Form submission** — The control's value is automatically submitted with the form via `setFormValue()`.
- **Form validation** — The control participates in constraint validation with `:valid`/`:invalid` pseudo-classes.
- **Form reset** — The control resets to its default state when the form is reset.
- **Form state restoration** — The browser can restore the control's state after navigation or restart.
- **Disabled state** — The control responds to `disabled` attribute changes on itself or ancestor `<fieldset>`.
- **Label association** — The control can be labeled with `<label>` elements.

## Usage

```js
import 'assign-gingerly/assignFeatures.js';
import { FaceUp } from 'face-up/FaceUp.js';

class MyInput extends HTMLElement {
    #internals;

    static supportedFeatures = {
        faceUp: {
            fallbackSpawn: FaceUp,
            callbackForwarding: [
                'formDisabledCallback',
                'formResetCallback',
                'formStateRestoreCallback'
            ],
            getSharedContext(instance) {
                return {
                    internals: instance.#internals
                };
            }
        }
    };

    constructor() {
        super();
        this.#internals = this.attachInternals();
    }
}

// assignFeatures calls FaceUp.onAssigned which sets static formAssociated = true
await customElements.assignFeatures(MyInput, {
    faceUp: { spawn: FaceUp }
});

customElements.define('my-input', MyInput);
```

That's it. No propagator, no manual callback forwarding, no event wiring.

- `static formAssociated = true` is set automatically by `FaceUp.onAssigned`.
- Form lifecycle callbacks are forwarded automatically via `callbackForwarding`.
- Property changes sync to `ElementInternals` via the feature's setters.

## Setting Values

Because `faceUp` is a getter-only property, `assignGingerly` merges directly into the feature instance. Set properties however you like:

```js
// Direct property access
el.faceUp.value = 'hello';

// Via assignGingerly (merges into the feature instance)
el.assignGingerly({ faceUp: { value: 'hello', required: true } });
```

Both approaches trigger the setter, which calls `setFormValue()` on the internals automatically.

## Validation

Set a custom validation message:

```js
el.faceUp.validationMessage = 'This value is not allowed.';
```

Or use the lower-level `setValidity()` API:

```js
el.faceUp.setValidity({ rangeUnderflow: true }, 'Value must be at least 0.');
```

Clear validation:

```js
el.faceUp.validationMessage = '';
// or
el.faceUp.setValidity({});
```

Built-in `required` validation is automatic — if `required` is `true` and `value` is `null` or `''`, the control is marked invalid with `valueMissing`.

## Form State Restoration

Pass a `state` parameter alongside `value` to enable proper form restoration:

```js
el.faceUp.state = 'palette/#7fff00';
el.faceUp.value = '#7fff00';
```

The `state` is stored internally by the browser and passed back to `formStateRestoreCallback` when the form is restored.

## API

### Properties

| Property | Type | Description |
|----------|------|-------------|
| `value` | `string \| File \| FormData \| null` | The submittable form value |
| `state` | `string \| File \| FormData \| null` | Internal state for form restoration |
| `disabled` | `boolean` | Whether the control is disabled |
| `required` | `boolean` | Whether the control requires a value |
| `validationMessage` | `string` | Custom validation error message |
| `form` | `HTMLFormElement \| null` | The associated form (read-only) |
| `validity` | `ValidityState \| null` | The validity state (read-only) |
| `willValidate` | `boolean` | Whether the control will be validated (read-only) |

### Methods

| Method | Returns | Description |
|--------|---------|-------------|
| `checkValidity()` | `boolean` | Returns true if the control is valid |
| `reportValidity()` | `boolean` | Shows browser validation UI if invalid |
| `setValidity(flags, message?, anchor?)` | `void` | Sets custom validity flags |
| `revalidate()` | `void` | Validates again without a value change, e.g. after a constraint on the `control` changed |

### Form Lifecycle Callbacks (forwarded via `callbackForwarding`)

| Callback | Description |
|----------|-------------|
| `formDisabledCallback(disabled)` | Sets `disabled` on face-up, and `formDisabled` on the host |
| `formResetCallback()` | Sets the value back to the default: the `value` attribute, or `null` if there is none |
| `formStateRestoreCallback(state, mode)` | Sets the value to `state`, for both `restore` and `autocomplete` |

These are forwarded automatically by `assign-gingerly`'s `callbackForwarding` mechanism — the host element does not need to implement them manually.

The callbacks set the value on the **host** (if it has a `value` property) as well as on face-up. The host's property is where the value lives, and its merges carry it back to face-up as for any other change.

## The default value

As on a native `<input>`, the `value` attribute is the **default** value, not the current one:

- It sets the initial value (through roundabout's `withAttrs`).
- Typing doesn't change it.
- `form.reset()` sets the value back to it, read at that moment.
- Changing it later changes the value too, as long as the user hasn't edited the value. Here, "hasn't edited" means the current value still equals the old attribute value.

face-up gives the host a `defaultValue` property, which reads and writes the `value` attribute, unless the host already has one. Unlike `<input>`, it is `null`, not `''`, when there is no attribute, so a reset leaves the element out of the form data.

Setting `host.defaultValue` takes effect at once. A `setAttribute('value', …)` takes effect a moment later, when face-up's attribute observer runs. face-up uses a `MutationObserver` rather than `observedAttributes`, because truth-sourcer reflects every observed attribute.

## Host properties

| Property | Set by | Description |
|----------|--------|-------------|
| `defaultValue` | `onAssigned` (prototype) | Reads and writes the `value` attribute |
| `formDisabled` | `formDisabledCallback` | `true` while the element is disabled, including by an ancestor `<fieldset>`. Use it in merges, e.g. to disable an inner control. |

## A native control in the shadow root: `control`

When the value comes from an `<input>`, `<textarea>` or `<select>` in the host's shadow root, name it with a selector:

```JSON
"faceUp": {
    "customData": {
        "integrateWithRoundabout": true,
        "control": "input, textarea"
    }
}
```

With `control`, face-up:

- sets `host.value` from the control on `input`, synchronously, so the host's own `input` listeners already see the new value;
- re-dispatches the control's `change` from the host, since a native `change` isn't composed;
- anchors validation messages at the control;
- **mirrors the control's validity** (below).

It listens on the shadow root, open or closed, so the host must forward `connectedCallback` to face-up if the shadow root is attached after the feature is created. el-maker does this.

### Validity mirroring

With `control`, the host's validity is the control's: every `ValidityState` flag is copied, with the browser's own message, anchored at the control. So `type=email`, `pattern`, `minlength`, `min` / `max` / `step` and `badInput` reach the form, and `:invalid`, `:user-invalid`, `checkValidity()` and blocked submission work on the host as on a native input.

| Source | Wins when |
|---|---|
| The author's `validationMessage` | Always first (`customError`) |
| The control's validity | Otherwise, when `control` is set and found |
| face-up's own `required` check | Without `control` (or before the control exists). With it, forward `required` to the control, which then reports `valueMissing` itself, with the browser's message. **While face-up's `required` and the control's disagree** (the element hasn't forwarded a change yet), face-up's decides `valueMissing`; every other flag is still the control's. |

face-up's `required` starts from `host.required` when the feature is created (if the host has a boolean `required` and no initial value was passed), so it's right before any merge forwards it.

Validation runs when the value changes, and on `input` and `change` from the control. A disabled control is never invalid, as natively.

When a constraint on the control changes without the value changing (`pattern`, `min`, `type`, … set later), call `revalidate()`, for example from the merge that forwards it. assign-gingerly calls a method with `|` only if it's listed in `withMethods`:

```JSON
"assignOptions": {
    "withMethods": ["revalidate"]
},
"merges": [
    {
        "ifKeyIn": ["pattern"],
        "assign": {
            "?.shadowRoot?.🔍?.input?.pattern": "?.pattern",
            "?.faceUp?.revalidate|": "?.pattern"
        }
    }
]
```

(On the last segment, `|` calls the method with no arguments and ignores the right-hand side.)

## How it integrates

The key insight: because `assignFeatures` installs `faceUp` as a **getter-only** property on the prototype, `assignGingerly` automatically merges object values into the existing feature instance rather than replacing it. This means:

1. The feature's setters fire on every property assignment.
2. Each setter syncs to `ElementInternals` immediately.
3. No event bus, no propagator, no intermediate layer — just property access.

```js
// All of these trigger the setter → sync to internals:
el.faceUp.value = 'x';
el.assignGingerly({ faceUp: { value: 'x' } });
```

## Requirements

The host custom element **must**:

1. Call `this.attachInternals()` in its constructor
2. Pass the internals via `getSharedContext` in `supportedFeatures`
3. Include the form lifecycle callbacks in `callbackForwarding`

Both `static formAssociated = true` and form lifecycle callback forwarding are handled automatically — no manual boilerplate needed in the host element.

## Roundabout Integration

For projects using [roundabout](https://github.com/bahrus/roundabout), `face-up` exports merge rules and attribute patterns that wire up property forwarding automatically:

```js
import { faceUpMerges, faceUpWithAttrs } from 'face-up/RAConfig.mjs';

export const raConfig = {
    //optional
    propagate: ['value', 'disabled', 'required', /* ... */],
    merges: [
        ...faceUpMerges,
        // ...your other merges
    ]
};

export const cef = {
    features: {
        roundabout: {
            customData: { raConfig },
            withAttrs: {
                ...faceUpWithAttrs,
                // ...your other attrs
            }
        }
    }
};
```

### Merges

When `value`, `state`, `disabled`, `required`, or `validationMessage` change on the view model, roundabout forwards them to the `faceUp` feature's setters, which sync to `ElementInternals` automatically.

If you use a different feature key, call the function form:

```js
import { getFaceUpMerges } from 'face-up/RAConfig.mjs';

merges: [...getFaceUpMerges('formControl')]
```

### Attribute Patterns (`faceUpWithAttrs`)

Provides `withAttrs` configuration for parsing form-associated attributes from markup. All entries except `value` are `sourceOfTruth: true`, and all have appropriate `valIfNull` defaults. `value` isn't a source of truth because the attribute is the default value (see [The default value](#the-default-value)).

| Attribute | Property | Type | Default |
|-----------|----------|------|---------|
| `value` | `value` | String | `null` |
| `disabled` | `disabled` | Boolean | `false` |
| `required` | `required` | Boolean | `false` |
| `validation-message` | `validationMessage` | String | `''` |

## Viewing Demos Locally

1. Install git
2. Fork/clone this repo
3. Install node.js
4. Open command window to folder where you cloned this repo
5. > git submodule add https://github.com/bahrus/types.git types
6. > git submodule update --init --recursive
7. > npm install
8. > npm run serve
9. Open http://localhost:8000/demo/ in a modern browser