# Controls and tilt

[Documentation](README.md) · [Setup and commands](../README.md)

## Input selection

Each player uses one input; selecting another replaces it. New profiles default to WASD on desktop, Touch without a fine pointer (phones/tablets). Connecting a gamepad never changes this. Browsers supporting the Gamepad API always list Gamepad, disabled with an explanation until connected. Disconnecting never clears its selection. Legacy multi-selections migrate to the first supported input in Mouse, WASD, Arrows, Gamepad, Touch, Tilt order; the old list stays backed up locally. Selection persists across reloads per local profile (guests separately), without cloud sync. The control hint names it.

Local two-player preserves valid assignments and resolves conflicting/unavailable defaults where hardware permits, changing as few assignments as possible. Ties preserve P1; alternatives follow Mouse, WASD, Arrows, Gamepad, Touch order. Exclusive inputs assigned to one player are disabled for the other.

Both Touch halves can coexist; two Gamepad assignments require two connected controllers. One disconnect never reassigns the other's controller. Missing selected hardware blocks Start until reconnected or replaced; explanations appear beside input fields. Tournament conflicts still require manual resolution before each match.

## Gamepad menus

Standard-mapped controllers navigate with D-pad/left stick like arrow keys, repeating while held. A confirms focus; B returns one level like Esc. Start pauses matches or resumes from Pause. A jump button held from a menu into play does not jump until it is released and pressed again.

The focus mark appears: a control with a border recolours it magenta, a control without one shows an outline; mouse/touch hides it. Menu controls work regardless of match input. Nonstandard controllers retain their existing game controls.

## Touch controls

One person on touch sees the controls all the time, at their standard places or at their own, and a tap counts only on a control: stick and jump button, or the cross of arrows ("Cross"), plus crouch and reactions where the match has them. Two people at one screen have no fixed places: the left half belongs to P1, the right to P2, and each stick starts under the finger.

Settings, Input, "Arrange controls" opens an editor that moves, resizes and fades each control, upright and sideways apart, on this device only. It always shows every control a mode may bring, crouch included (the playtest brings it). Done saves, Cancel, Escape and the system's Back close without saving. It is off only in a paused match with two people at the device; a tap then says so.

A three-second startup hint explains controls. In a new player's first match (the one the first PLAY after onboarding starts) it stays until that player's first ball touch, larger and on a dark plate; keyboard, pad and tilt hints sit on the player's own half. For one person on Touch, animations match stick/button positions and sizes. "Stick up" shows only an upward-moving stick. Hints pass touches through; the hints for two people on Touch stay in their halves. Keyboard, mouse, pad and tilt legends end above the wobbles' heads, so the faces stay free; in a window narrower than 4:3 they start under the court instead, on the free sand. Two people at one device get one legend per court half, each with the move and jump controls of the device on that side.

The help line under the court names only the controls of the device each local player steers with (remapped keys and pad buttons included, touch after denied tilt); two players read `P1: … · P2: …`. Bot vs bot and the tournament overview name no device. Captions and the help line are white on an ink plate, so they read on bright and dark sand. On a phone only one help shows at a time: the start hint, then the hint to turn the phone, then the help line.

## Tilt controls

On tilt-capable devices, sensitivity is adjustable only in Settings, from 1 to 10. Welcome and match setup still offer Tilt without a slider. Tournament setup, bracket and local two-player pickers do not offer it, because two people share one device; a Tilt saved before stays visible but disabled, and Start stays disabled until someone picks another input. Higher values need less tilt; default 5 preserves the previous feel. Sensitivity applies to all local profiles, survives reloads and takes effect when changed during Pause.

"Recenter tilt" appears only in Settings, also accessible during matches through the top-right gear. It makes the current holding angle neutral. Label, explanation and confirmation follow the selected language; without sensor permission, recentering is disabled.
