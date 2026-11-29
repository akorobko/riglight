# Setting up Riglight

About five minutes. The Axe-Fx III connects to the computer that runs the Stream Deck app by
USB; a 5-pin MIDI cable is optional.

## 1. Connect the unit

Connect the Axe-Fx III's USB port to the computer. On Windows, install Fractal Audio's USB
driver first; macOS needs none.

On macOS, Axe-Edit can stay open: Riglight and Axe-Edit share the port. On Windows only one app
can use the port at a time, so close Axe-Edit and Fractal-Bot while Riglight runs.

## 2. Install Riglight

Download `Riglight-<version>.streamDeckPlugin` from the
[latest release](https://github.com/akorobko/riglight/releases/latest) (under **Assets**) and
double-click it.
The Stream Deck app (7.1 or later) installs the plugin and a **Riglight** profile for each
Stream Deck model. A newer version installs over an older one and keeps your settings.

## 3. Check the unit's MIDI channel

Preset keys load presets with a Program Change on the unit's MIDI channel. Riglight sends on
channel 1, the unit's default. On the unit, **Setup → MIDI/Remote → MIDI Channel** should be 1;
if you use another channel there, set the same one on the Control Center's Connection page.

## 4. Open the Riglight profile

In the Stream Deck app, switch the deck to the **Riglight** profile. Or drag Riglight's **Open
Riglight** action onto a key of any profile and press it; a hold on the page key (bottom right)
goes back.

![The Perform page on a Stream Deck XL](images/perform.png)

The page key steps through the pages: **Perform**, **Blocks** (the loaded preset's blocks in
chain order), **Scenes** and **Presets**. A hold on a block key opens its channels A to D.

## 5. Check the connection

The Status key shows **Axe-Fx III** and a green **LIVE**. Tap it: the Control Center opens in
your browser on its Connection page. Its Setup Assistant checks the port, the unit's replies and
preset select (press **Try it**), and says what to change when a check stays red.

![The Setup Assistant with every check green](images/setup-assistant.png)

## The 5-pin cable: tuner and tempo beat

Over USB the unit sends nothing by itself, so Riglight asks it a few times a second (Updates:
Polling) and every change shows within a moment. The tuner note and the tempo beat only come out
of the unit's 5-pin **MIDI Out**. To get them:

1. Connect the unit's MIDI Out to the MIDI In of a MIDI interface on the computer.
2. On the unit: **Setup → MIDI/Remote → Send Realtime SysEx: On**. **Send MIDI PC: On** is
   optional; it makes preset changes on the unit show at once.
3. On the Control Center's Connection page, pick that interface as the **5-pin MIDI input**.

With the beat arriving, Updates (Auto) switches to Real time. A hold on the Status key steps
Updates between Auto, Polling and Real time.

The 5-pin path has been tested against the simulator only so far, not with a real cable;
please write to [support@ratio32.com](mailto:support@ratio32.com) with how it goes.

## When something does not work

| What you see                                     | What to change                                                                                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| The Status key says offline                      | Check the USB cable and that the unit is on. A booting unit answers once its front panel is up; Riglight waits a few seconds first. |
| Preset keys do nothing; scenes and blocks work   | The unit listens on another MIDI channel: set **MIDI Channel** on the unit to 1, or the Control Center's channel to the unit's.     |
| Nothing arrives on Windows                       | Close Axe-Edit and Fractal-Bot, and check that Fractal Audio's USB driver is installed.                                             |
| The tuner says it needs the 5-pin cable          | See [the 5-pin cable](#the-5-pin-cable-tuner-and-tempo-beat).                                                                       |
| The beat check stays red with the cable in place | **Send Realtime SysEx** is off on the unit, or the Control Center has another 5-pin input picked.                                   |
| Keys show "?"                                    | Quit the Stream Deck app completely and open it again.                                                                              |

Still stuck? Write to [support@ratio32.com](mailto:support@ratio32.com) with what
the Setup Assistant shows and a copy of the MIDI log from the Connection page.
