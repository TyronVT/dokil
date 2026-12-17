// @ts-expect-error The package has types, but its exports field hides them.
import { Event, EventTarget } from 'event-target-shim';

// React Native 0.81 has no Event or EventTarget, and the Stellar library's eventsource extends both when it loads.
const g = globalThis as Record<string, unknown>;
g.Event ??= Event;
g.EventTarget ??= EventTarget;
