# Main-screen tooltip appearance

Before screenshots use base `bddc62ea`; after screenshots use this branch's production build. Each pair uses the same profile, locale (German), viewport and reduced-motion setting. The animated scene and random tagline can differ.

| State | Before | After |
| --- | --- | --- |
| Desktop, inventory hover (1280 × 800) | [Before](before-desktop-hover.png) | [After](after-desktop-hover.png) |
| Desktop, Settings focus (1280 × 800) | [Before](before-desktop-focus.png) | [After](after-desktop-focus.png) |
| Mobile viewport, inventory hover (393 × 727) | [Before](before-mobile-hover.png) | [After](after-mobile-hover.png) |
| Mobile viewport, Settings focus (393 × 727) | [Before](before-mobile-focus.png) | [After](after-mobile-focus.png) |

Mobile hover represents a mouse attached to the narrow viewport; native touch dismissal is tested separately. The captures show the styled tooltip immediately after the pointer event or focus, before any browser tooltip delay. Appearance awaits maintainer approval before merge.
