# Phone test for live watching (#2895)

Question: does an iPhone get warmer, slower or empty sooner when it sends its match to spectators?

## Start the server (operator)

On the Mac with the checkout of the experiment branch:

```
pnpm install
pnpm build:test
cd packages/server && PORT=8791 node --import tsx test/watch-phone.ts
```

In a second terminal: `tailscale serve --bg --https=8443 http://127.0.0.1:8791`. This is reachable only inside the tailnet. Do not use `tailscale funnel`, which is public.

The server keeps everything in memory, needs no database and puts one spectator into every running match. Every 30 seconds it prints `stream ON` with the seconds of play received, or `stream OFF so far`.

Afterwards: Ctrl+C, then `tailscale serve --https=8443 off`.

## Prepare

- You need the iPhone and a second device with a second person. Both must be in the tailnet and on the same Wi-Fi; there is no TURN relay in this setup.
- iPhone: charge to 80 % or more, then unplug it. Turn Low Power Mode off. Set a fixed brightness (Auto-Brightness off). Close other apps. Take off the case.
- In iOS, Settings > Battery > Battery Percentage: on.
- Let the iPhone rest for 15 minutes before each run, so that both runs start cool.
- Second device, both runs: `https://<mac>.<tailnet>.ts.net:8443/en/?wbdebug=1`
- In the game on the iPhone: Settings > FPS counter: on.

## Run A: stream on

1. On the iPhone open `https://<mac>.<tailnet>.ts.net:8443/en/?wbdebug=1&wbwatch=on`.
2. Write down the battery percentage and the time.
3. Start a quick online match on the iPhone first, then on the second device. The one who waits first is the host, and the host sends the larger part.
4. Play for 15 minutes. When a match ends, start a rematch at once. Do not leave the browser.
5. Every 5 minutes, write down the lowest FPS number you see in one rally.
6. The operator checks that the server prints `stream ON`.
7. After 15 minutes, write down the battery percentage. Feel the back of the iPhone near the camera: cool, warm or hot.

## Run B: stream off

Rest for 15 minutes. Then repeat run A with `wbwatch=off` in the address. The server must print `stream OFF`.

If you have the time, add a third run with `wbwatch=on`. If the two "on" runs differ from each other as much as "on" differs from "off", the test shows no effect.

| | Battery start | Battery end | Lowest FPS at 5 / 10 / 15 min | Heat by hand |
|---|---|---|---|---|
| A: on | | | | |
| B: off | | | | |

## Read the result

- Stop, if the "on" run uses at least 3 percentage points more battery, has a clearly lower FPS number, or is hot when "off" is only warm. Repeat both runs once before you decide.
- Go on, if the runs differ by 0 to 2 points and look and feel the same.

## What this test cannot show

- The battery display moves in steps of 1 %, so two readings can be off by up to 1 point per run. A cost below about 2 points in 15 minutes stays invisible.
- Two runs are not a statistic. Room temperature, battery age, brightness and the course of the match change the result, perhaps more than the stream does.
- Heat by hand is a feeling, and the FPS number is a reading by eye.
- It covers one iPhone on Wi-Fi. On mobile data the radio can cost more for the extra message each second. Older phones and Android are not covered.
- It says nothing about the spectator's phone.
