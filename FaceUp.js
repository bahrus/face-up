// @ts-check
/** @import {FaceUpProps, FeatureSpawnContext, ValidationFlags} from './types/face-up/types' */
/** @import {FeatureConfig} from './types/assign-gingerly/types' */

/**
 * FaceUp — A Custom Element Feature that adds Form Associated behavior
 * to a custom element via the ElementInternals API.
 *
 * This feature enables a custom element to:
 * - Participate in form submission (setFormValue)
 * - Participate in form validation (setValidity)
 * - Respond to form lifecycle callbacks (reset, restore, disabled state)
 * - Be styled with :valid/:invalid/:disabled pseudo-classes
 * - Be labeled with <label> elements
 *
 * The host custom element MUST:
 * - Call `this.attachInternals()` and pass the result via getSharedContext
 *
 * `static formAssociated = true` is set automatically via `static onAssigned`.
 *
 * Integration is seamless — because the feature is a getter-only property,
 * `assignGingerly` merges directly into the instance. The consumer simply
 * sets properties on the feature (e.g., `el.faceUp.value = x`) and the
 * setters handle syncing to ElementInternals automatically.
 *
 * @implements {FaceUpProps}
 */
/**
 * The ValidityState keys copied from a `control`.
 * @type {ReadonlyArray<keyof ValidationFlags>}
 */
const VALIDITY_FLAGS = [
    'valueMissing',
    'typeMismatch',
    'patternMismatch',
    'tooLong',
    'tooShort',
    'rangeUnderflow',
    'rangeOverflow',
    'stepMismatch',
    'badInput',
    'customError',
];

/** face-up's own message for valueMissing (the control's is used when it has one). */
const REQUIRED_MESSAGE = 'Please fill out this field.';

class FaceUp {

    /**
     * Called once by assignFeatures after registration.
     * - Sets `static formAssociated = true` on the host constructor so the
     *   consumer doesn't need to declare it manually.
     * - Gives the host a `defaultValue` property (unless it has one), which
     *   reads and writes the `value` attribute, as on a native `<input>`.
     * @param {typeof HTMLElement} ctr - The custom element constructor
     * @param {FeatureConfig} _featureConfig - The feature config
     * @param {string} key
     */
    static async onAssigned(ctr, _featureConfig, key) {
        // @ts-ignore — formAssociated is a custom element static property
        if (!ctr.formAssociated) {
            // @ts-ignore
            ctr.formAssociated = true;
        }
        if (!('defaultValue' in ctr.prototype)) {
            Object.defineProperty(ctr.prototype, 'defaultValue', {
                /** @this {HTMLElement} */
                get() {
                    return this.getAttribute('value');
                },
                /**
                 * @this {HTMLElement}
                 * @param {string | null | undefined} nv
                 */
                set(nv) {
                    const oldDefault = this.getAttribute('value');
                    if (nv == null) {
                        this.removeAttribute('value');
                    } else {
                        this.setAttribute('value', String(nv));
                    }
                    // Apply now, rather than when the attribute observer runs
                    const feature = /** @type {any} */ (this)[key];
                    if (feature && #onDefaultValueChanged in feature) {
                        feature.#onDefaultValueChanged(oldDefault);
                    }
                },
                enumerable: true,
                configurable: true,
            });
        }
        if(_featureConfig.customData?.integrateWithRoundabout){
            const { integrateWithRoundabout } = await import('./integrateWithRoundabout.js');
            await integrateWithRoundabout(FaceUp, key, ctr);
        }
    }

    /** @type {WeakRef<HTMLElement> | undefined} */
    #hostRef;

    /** @type {ElementInternals | undefined} */
    #internals;

    /** @type {string | File | FormData | null} */
    #value = null;

    /** @type {string | File | FormData | null} */
    #state = null;

    /** @type {boolean} */
    #disabled = false;

    /** @type {boolean} */
    #required = false;

    /** @type {string} */
    #validationMessage = '';

    /**
     * customData.control: a selector for the native control in the host's
     * shadow root that the value comes from.
     * @type {string | undefined}
     */
    #control;

    /**
     * The shadow root the control's `input` and `change` listeners are on.
     * @type {ShadowRoot | undefined}
     */
    #listenedRoot;

    /**
     * @param {HTMLElement} hostElement
     * @param {FeatureSpawnContext} ctx
     * @param {Partial<FaceUpProps>} [initVals]
     */
    constructor(hostElement, ctx, initVals) {
        this.#hostRef = new WeakRef(hostElement);
        if (ctx.shared) {
            this.#internals = ctx.shared.internals;
        }
        const control = ctx?.injection?.customData?.control;
        if (typeof control === 'string' && control) this.#control = control;
        if (initVals) {
            const { value, state, disabled, required, validationMessage } = initVals;
            if (value !== undefined) this.#value = value;
            if (state !== undefined) this.#state = state;
            if (disabled !== undefined) this.#disabled = disabled;
            if (required !== undefined) this.#required = required;
            if (validationMessage !== undefined) this.#validationMessage = validationMessage;
        }
        // Seed `required` from the host, in case the merge that forwards it
        // lands after the first validation. (With truth-sourcer's
        // booleanAttributes, host.required is already right by now.)
        if (initVals?.required === undefined) {
            const hostRequired = /** @type {any} */ (hostElement).required;
            if (typeof hostRequired === 'boolean') this.#required = hostRequired;
        }
        // Sync initial state to internals
        this.#syncFormValue();
        this.#validateInternal();

        this.#observeDefaultValue(hostElement);
        if (this.#control) {
            this.#listenToControl(hostElement);
        }
    }

    /**
     * Forwarded by callbackForwarding. Only needed with `control`: the shadow
     * root may not exist yet when the feature is created.
     */
    connectedCallback() {
        if (!this.#control) return;
        const host = this.#hostRef?.deref();
        if (!host) return;
        this.#listenToControl(host);
        // The shadow root may be attached later in this same connect
        // (by templateMaker, for example).
        queueMicrotask(() => this.#listenToControl(host));
    }

    // ─── Public Properties ───────────────────────────────────────────

    get value() { return this.#value; }
    set value(v) {
        this.#value = v;
        this.#syncFormValue();
        this.#validateInternal();
        if (this.#control) this.#revalidateSoon();
    }

    get state() { return this.#state; }
    set state(v) {
        this.#state = v;
        this.#syncFormValue();
    }

    get disabled() { return this.#disabled; }
    set disabled(v) {
        this.#disabled = !!v;
    }

    get required() { return this.#required; }
    set required(v) {
        this.#required = !!v;
        this.#validateInternal();
    }

    get validationMessage() { return this.#validationMessage; }
    set validationMessage(msg) {
        this.#validationMessage = msg;
        this.#validateInternal();
    }

    // ─── Read-only Form Control Accessors ────────────────────────────

    /** The form element the host is associated with */
    get form() { return this.#internals?.form ?? null; }

    /** The ValidityState of the control */
    get validity() { return this.#internals?.validity ?? null; }

    /** Whether the control will be validated */
    get willValidate() { return this.#internals?.willValidate ?? false; }

    // ─── Form Control Methods ────────────────────────────────────────

    /**
     * Validates again without a value change. With `control`, call it after
     * changing a constraint on the control (pattern, min, type, …), e.g. from
     * the merge that forwards it: `'?.faceUp?.revalidate|'`.
     */
    revalidate() {
        this.#validateInternal();
    }

    /** @type {boolean} */
    #revalidateQueued = false;

    /**
     * With `control`: the element's merges may forward a new value to face-up
     * before they forward it to the control, so validate again once they're
     * done. Coalesced to one microtask.
     */
    #revalidateSoon() {
        if (this.#revalidateQueued) return;
        this.#revalidateQueued = true;
        queueMicrotask(() => {
            this.#revalidateQueued = false;
            this.#validateInternal();
        });
    }

    /** Runs constraint validation and returns true if valid */
    checkValidity() {
        return this.#internals?.checkValidity() ?? true;
    }

    /** Runs constraint validation and shows the browser validation UI if invalid */
    reportValidity() {
        return this.#internals?.reportValidity() ?? true;
    }

    /**
     * Sets custom validity flags and message on the control.
     * @param {ValidationFlags} flags - ValidityStateFlags object
     * @param {string} [message] - Validation message (required if any flag is true)
     * @param {HTMLElement} [anchor] - Element to anchor the validation popup to
     */
    setValidity(flags, message, anchor) {
        if (!this.#internals) return;
        if (message) {
            this.#internals.setValidity(flags, message, anchor);
        } else {
            // Clear validity — no flags set
            this.#internals.setValidity({});
        }
    }

    // ─── Form Lifecycle Callbacks (forwarded via callbackForwarding) ─

    /**
     * Called when the host element's disabled state changes.
     * @param {boolean} isDisabled
     */
    formDisabledCallback(isDisabled) {
        this.#disabled = isDisabled;
        // The only way the element can tell that an ancestor <fieldset>
        // disabled it, for its merges (e.g. to disable an inner control).
        const host = /** @type {any} */ (this.#hostRef?.deref());
        if (host) host.formDisabled = isDisabled;
    }

    /**
     * Called when the form is reset.
     * The value goes back to the default: the host's `value` attribute, read
     * now (null, so left out of the form data, if there is none). State and
     * the validation message are cleared.
     */
    formResetCallback() {
        const host = this.#hostRef?.deref();
        this.#state = null;
        this.#validationMessage = '';
        this.#applyValue(host, host ? host.getAttribute('value') : null);
    }

    /**
     * Called when the browser restores form state (navigation, restart)
     * or when autofill sets a value.
     * @param {string | File | FormData | null} state
     * @param {'restore' | 'autocomplete'} mode
     */
    formStateRestoreCallback(state, mode) {
        if (mode === 'restore') this.#state = state;
        this.#applyValue(this.#hostRef?.deref(), state);
    }

    // ─── Private Methods ─────────────────────────────────────────────

    /**
     * Sets the value on the host, if it has a `value` property (its merges
     * then carry it back here), and on face-up's own copy, so an element
     * that doesn't forward `value` to face-up still works.
     * A non-string (File, FormData) is only kept in face-up's copy.
     * @param {HTMLElement | undefined} host
     * @param {string | File | FormData | null | undefined} value
     */
    #applyValue(host, value) {
        const v = value ?? null;
        if (host && 'value' in host && (v === null || typeof v === 'string')) {
            /** @type {any} */ (host).value = v;
        }
        this.value = v;
    }

    /**
     * The value the user sees: the host's, or face-up's own copy if the host
     * has no `value` property.
     * @param {HTMLElement} host
     */
    #currentValue(host) {
        return 'value' in host ? /** @type {any} */ (host).value : this.#value;
    }

    /**
     * The `value` attribute (the default) changed from oldDefault.
     * As on native inputs, the current value follows it only while the user
     * hasn't edited the value, which here means: while the current value
     * still equals the old default.
     * @param {string | null} oldDefault
     */
    #onDefaultValueChanged(oldDefault) {
        const host = this.#hostRef?.deref();
        if (!host) return;
        const newDefault = host.getAttribute('value');
        if (newDefault === oldDefault) return;
        const current = this.#currentValue(host);
        const unedited = current == null
            ? oldDefault === null
            : oldDefault !== null && String(current) === oldDefault;
        if (unedited) this.#applyValue(host, newDefault);
    }

    /**
     * Watches the `value` attribute without adding it to observedAttributes,
     * so truth-sourcer, which reflects every observed attribute, leaves it alone.
     * @param {HTMLElement} host
     */
    #observeDefaultValue(host) {
        const observer = new MutationObserver(records => {
            for (const record of records) {
                this.#onDefaultValueChanged(record.oldValue);
            }
        });
        observer.observe(host, {
            attributes: true,
            attributeFilter: ['value'],
            attributeOldValue: true,
        });
    }

    /**
     * The host's shadow root, open or closed.
     * @param {HTMLElement} host
     */
    #shadowRoot(host) {
        return this.#internals?.shadowRoot ?? host.shadowRoot;
    }

    /**
     * The native control named by customData.control, if any.
     * @param {HTMLElement} host
     * @returns {Element | null}
     */
    #findControl(host) {
        if (!this.#control) return null;
        return this.#shadowRoot(host)?.querySelector(this.#control) ?? null;
    }

    /**
     * @param {HTMLElement} host
     * @param {EventTarget | undefined} source
     * @returns {source is HTMLInputElement}
     */
    #isControl(host, source) {
        return source instanceof Element
            && source !== host
            && source.getRootNode() === this.#shadowRoot(host)
            && source.matches(/** @type {string} */ (this.#control))
            && 'value' in source;
    }

    /**
     * Listens on the shadow root (open or closed), once per root:
     * - `input` from the control updates the value synchronously. The shadow
     *   root is on the event's path before the host, so the host's own
     *   `input` listeners already see the new value. (A listener on the host
     *   couldn't tell where the event came from in a closed shadow root.)
     * - A native `change` isn't composed, so it stops at the shadow root.
     *   It's re-dispatched from the host.
     * @param {HTMLElement} host
     */
    #listenToControl(host) {
        const root = this.#shadowRoot(host);
        if (!root || root === this.#listenedRoot) return;
        this.#listenedRoot = root;
        root.addEventListener('input', e => {
            const source = e.target ?? undefined;
            if (this.#isControl(host, source)) {
                this.#applyValue(host, source.value);
            }
        });
        root.addEventListener('change', e => {
            if (!this.#isControl(host, e.target ?? undefined)) return;
            // The control's validity can change without the value changing
            this.#validateInternal();
            if (e.composed) return;
            host.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }

    /**
     * Syncs the current value (and optional state) to ElementInternals.
     */
    #syncFormValue() {
        if (!this.#internals) return;
        if (this.#value === null) {
            this.#internals.setFormValue(null);
        } else if (this.#state !== null) {
            this.#internals.setFormValue(this.#value, this.#state);
        } else {
            this.#internals.setFormValue(this.#value);
        }
    }

    /**
     * Runs validation. In order of precedence:
     * 1. The author's validationMessage (customError).
     * 2. With `control` (and the control found): the control's own validity,
     *    copied flag by flag, with the browser's message. face-up's own
     *    `required` check is skipped: the element forwards `required` to the
     *    control, which reports valueMissing itself.
     * 3. Otherwise, face-up's `required` check.
     */
    /** No value, for `required`. */
    #isEmpty() {
        return this.#value === null || this.#value === undefined || this.#value === '';
    }

    #validateInternal() {
        if (!this.#internals) return;
        const host = this.#hostRef?.deref();
        if (!host) return;
        const control = /** @type {HTMLInputElement | null} */ (this.#findControl(host));
        // With `control`, the message bubble points at the control
        const anchor = control ?? host;

        if (this.#validationMessage) {
            this.#internals.setValidity(
                { customError: true },
                this.#validationMessage,
                anchor
            );
        } else if (control && control.validity) {
            // A disabled (or otherwise barred) control is never invalid
            if (!control.willValidate) {
                this.#internals.setValidity({});
                return;
            }
            /** @type {ValidationFlags} */
            const flags = {};
            for (const key of VALIDITY_FLAGS) {
                if (control.validity[key]) flags[key] = true;
            }
            let message = control.validationMessage;
            // The element may not have forwarded `required` to the control yet
            // (or removed it). While the two disagree, face-up's `required`
            // decides valueMissing; every other flag is still the control's.
            if (this.#required !== !!control.required) {
                if (this.#required && this.#isEmpty()) {
                    flags.valueMissing = true;
                    message ||= REQUIRED_MESSAGE;
                } else if (flags.valueMissing) {
                    delete flags.valueMissing;
                    // The control's message was for valueMissing
                    if (Object.keys(flags).length === 0) message = '';
                }
            }
            if (Object.keys(flags).length > 0) {
                this.#internals.setValidity(flags, message || REQUIRED_MESSAGE, control);
            } else {
                this.#internals.setValidity({});
            }
        } else if (this.#required && this.#isEmpty()) {
            this.#internals.setValidity(
                { valueMissing: true },
                REQUIRED_MESSAGE,
                anchor
            );
        } else {
            this.#internals.setValidity({});
        }
    }
}

export { FaceUp };
