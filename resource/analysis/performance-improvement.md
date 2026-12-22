# Turnstone: battery, CPU and memory efficiency analysis

Scope: the Android app (Expo, React Native 0.87, Reanimated 4) in this repository, as of version 0.4.0.
Method: static reading of the source. No profiling was run, so every cost estimate below is an
estimate to be confirmed with the measurement plan at the end.

Turnstone is an SSH file browser. Its only long-lived peer is the remote SSH host (often a laptop or
desktop), reached through `ssh2` over `react-native-tcp-socket`. All background activity therefore
comes from three sources: the SSH connection itself (keepalive, reconnect), the change watcher
(stat polling plus a long-running `inotifywait` exec), and WebViews kept alive for open files.

## 1. Summary of findings

| # | Finding | Impact | Effort |
|---|---|---|---|
| F1 | Directory poll runs every 20 s regardless of app foreground state or tree route focus, and keeps running even when `inotifywait` is active | High | S |
| F2 | `inotifywait` exec stays open while the app is backgrounded; every remote file event wakes the JS thread and the radio | High | S |
| F3 | File poll timer keeps rescheduling every 5 s even when the app is backgrounded or no watched file is focused (work is skipped, wakeup is not) | Medium | S |
| F4 | Reconnect loop is unbounded, has no jitter, is not gated on AppState, and a failed resume probe resets backoff to 1 s | Medium | S |
| F5 | Dead-peer detection relies only on SSH keepalive (15 s x 3); resume probe `stat('/')` has no timeout | Medium | S |
| F6 | Every open file stays mounted (hidden with `display: none`) with its own WebView; no cap on open files | High (memory) | M |
| F7 | File watch is torn down and re-created on every `FileScreen` re-render because `isFocused` is a new function each render | Medium | S |
| F8 | Socket byte-counting probe stays attached for the whole connection lifetime | Low | S |
| F9 | No pulse, breathing or glow animations exist; the only custom animation is a one-shot splash fade | None | n/a |

## 2. Animations

### 2.1 What exists

- `src/ui-component/animated-icon.tsx:10-67` (`AnimatedSplashOverlay`, mounted from
  `src/controller/expo-router/root-shell.tsx:10`): a single Reanimated `Keyframe` entering
  animation of 600 ms (`animated-icon.tsx:8`, `:42`). It runs on the UI thread, and on completion it
  calls `scheduleOnRN(setVisible, false)` (`:45`) which unmounts the overlay (`:14-16`). Cost: one
  burst of about 36 frames at startup, then zero. The `Keyframe` object is rebuilt on each render
  (`:18-35`) but the component renders only two or three times.
- `src/ui-component/file-preview/zoomable-image.tsx:114-175`: `withTiming` snaps triggered only by
  gestures (pan end, pinch end, double tap). Gesture-driven, finite, UI thread. No idle cost.
- `Modal animationType` fades and slides (for example `src/ui-component/server/server-form.tsx:276`,
  `src/ui-component/server/fingerprint-modal.tsx:122`): platform transitions, finite.
- Native `ActivityIndicator` spinners while loading (for example
  `src/ui-component/server/connecting-overlay.tsx:29`, `src/ui-component/tree/tree-browser.tsx:63`,
  `src/ui-component/code-viewer/file-viewer.tsx:673`). These are Android `ProgressBar` drawables
  animated on the UI/render thread with no JS involvement, shown only while a request is in flight.

### 2.2 What does not exist

A search for `withRepeat`, `Animated.loop`, `setInterval`, Lottie and CSS `@keyframes` in the
native code and the bundled viewer HTML found no looping animation. There is no "pulse", breathing,
glow or status-dot animation anywhere in the app.

### 2.3 Pulse versus discrete blink evaluation

Because there is no pulsing animation, there is nothing to replace. For future reference (for
example if a "connected" or "reconnecting" indicator is added):

- A smooth Reanimated loop runs on the UI thread at display refresh rate (60 to 120 Hz), keeping
  the render thread and GPU awake continuously; JS stays idle.
- A discrete blink driven by `setInterval` plus React state toggles every 500 to 1000 ms wakes the
  JS thread, runs a reconciliation and commits one frame per toggle (1 to 2 frames per second
  instead of 60 to 120). This does save power on screen, mainly by letting the render thread and
  GPU idle between toggles.
- Best option for an indicator: a static colour change with no animation at all, or a finite
  animation (pulse three times then stop). Any loop must stop when `AppState` is not `active` and
  when the owning screen is unfocused.

The existing `ActivityIndicator` in `connecting-overlay.tsx:29` is only visible while connecting, so
replacing it with a blink would save nothing measurable. No change recommended.

## 3. CPU, network and memory hot spots

### 3.1 Change watcher polling (F1, F3)

Constants (`src/util/constant.ts:25-29`): file poll every 5 000 ms, directory poll every 20 000 ms,
inotify dirty debounce 300 ms.

File poll, `src/business/service/change-watcher-service.ts:252-266` and `:335-362`:
- `_onFilePollTimer` always calls `_scheduleFilePoll` (`:265`) as long as any file watch exists.
- The foreground and focus check (`treeReconcileUtil.isPollingActive`,
  `src/util/tree-reconcile-util.ts:55-59`) is evaluated per watch inside `_pollFileWatch`
  (`change-watcher-service.ts:341-347`). If it fails, the network call is skipped, but the timer
  still fires every 5 s. Result: 12 JS wakeups per minute while any file is open, even with the
  tree route or the app in the background (subject to how Android delivers JS timers when the
  activity is paused, see section 4).
- When polling is active, each tick issues one SFTP `stat` per focused file (only one file can be
  focused at a time, see `open-file-screens.tsx:112`).

Directory poll, `change-watcher-service.ts:268-303` and `:364-397`:
- `_onDirectoryPollTimer` has no foreground or focus check at all. Every 20 s it calls
  `_refreshDirectory` for the root plus every expanded directory
  (`src/controller/expo-router/tree.tsx:366-376`), each doing an SFTP `stat`, and a full
  `listDirectory` plus reconcile when the mtime changed (`:382-393`).
- The directory watch is registered in a `useEffect` keyed only on `[host]`
  (`tree.tsx:378-406`), so it lives as long as the tree route is mounted, including when the user
  is on the git, search or settings route. The tree route already tracks focus in
  `isRouteFocusedRef` (`tree.tsx:118-128`) but does not pass it to the watcher.
- The 20 s poll keeps running even when `inotifywait` is active (`:281-282`), which makes it
  redundant in the common case.

Cost estimate with 10 expanded directories: 11 SFTP round trips every 20 s (33 per minute), each
one a small encrypted packet exchange that keeps the Wi-Fi or cellular radio out of its low-power
state. On cellular, a radio tail of several seconds per wakeup makes this the largest steady drain
while the app is in the foreground and idle.

### 3.2 inotify long-running exec (F2)

`change-watcher-service.ts:439-468` starts `inotifywait -m` over SSH (`:147-154`). Output is parsed
on the JS thread line by line (`:504-549`) and each event schedules a debounced forced refresh
(`:546-548`). The exec is only stopped when the directory watch is removed or the transport closes
(`:470-482`, `:606-635`); the `AppState` handler (`:207-216`) does not stop it on background.

While the app is backgrounded, activity on the remote host inside watched directories (for example
a build writing into `dist/` or `node_modules/`) pushes bytes over the socket. The native TCP
module delivers them to JS, which parses them and schedules refreshes. That is CPU and radio work
the user cannot see.

When the exec closes, it is restarted with backoff (`:484-502`) using the shared
`backoffUtil` (`src/util/backoff-util.ts:4-10`: 1 s doubling to a 30 s cap). There is no attempt
limit, so on a host where `inotifywait` keeps exiting (for example watch limit exhausted) the app
retries every 30 s forever.

### 3.3 SSH connection, keepalive and reconnect (F4, F5)

- Keepalive: `src/lib/ssh2-client-base.ts:234-247` passes `keepaliveInterval: 15000` and
  `keepaliveCountMax: 3` (`constant.ts:193-194`). `ssh2` implements this with a JS interval, so an
  open connection wakes JS and sends a packet every 15 s while timers run. With no keepalive the
  NAT or Wi-Fi idle timeout could drop the session, so this is a deliberate trade-off.
- Reconnect: `src/business/service/connection-manager-service.ts:262-296`. Every loss schedules a
  reconnect with `backoffUtil.delayMs` (1, 2, 4, 8, 16, 30, 30, ... s). There is no maximum attempt
  count, no jitter, and no `AppState` check before scheduling or when the timer fires (`:292-296`).
  Each attempt resolves credentials (secure store or keychain read, `:317-339`), builds a new
  transport and opens a TCP connection with `readyTimeout: 20000` (`constant.ts:195`).
- Backoff reset: `_onProbeFailed` sets `reconnectAttempt = 0` (`:252-260`) and
  `_retryConnectionNow` also resets to 0 (`:140-147`) whenever any caller asks for a transport
  while reconnecting (`:63-65`). This is good for user-initiated actions but means a resume or a
  UI fetch restarts the 1 s cadence.
- Listener hygiene is fine: `subscribeToClose` returns an unsubscribe (`ssh2-client-base.ts:72-78`),
  the change watcher unsubscribes on transport change and idle (`change-watcher-service.ts:198-202`,
  `:637-645`), and both services remove their `AppState` subscription in `destroy()`
  (`connection-manager-service.ts:102-105`, `change-watcher-service.ts:135-145`). No leak found.

### 3.4 Open file screens and WebViews (F6, F7)

- `src/ui-component/open-screens/open-file-screens.tsx:120-134` renders every path in
  `openFilePaths` and hides inactive ones with `display: 'none'` (`:137-140`). There is no cap on
  the number of open files (`src/util/open-screens-util.ts` has no limit). Each code, markdown,
  mermaid, PDF or HTML screen holds its own `WebView` (`code-viewer-webview.tsx:292`,
  `markdown-webview.tsx:58`, `mermaid-diagram.tsx:151`, `pdf-viewer-webview.tsx:185`,
  `html-preview-webview.tsx:24`), and each WebView keeps its DOM, its JS heap (highlight.js,
  mermaid or pdf.js bundles) and the loaded file text. Ten open files can mean ten renderer
  instances in memory. On low-RAM devices this raises the chance that Android kills the app in the
  background, which then forces a cold start, a new SSH handshake and a full reload: a battery
  cost in its own right.
- `src/ui-component/open-screens/file-screen.tsx:89-91` defines `isViewerFocused` as a new
  function on every render and passes it to `FileViewer` (`:122-129`). `FileViewer`'s watch effect
  lists `props.isFocused` as a dependency (`src/ui-component/code-viewer/file-viewer.tsx:632-659`).
  So every `FileScreen` re-render unsubscribes and re-subscribes the file watch, calls
  `getTransport` again, resets `lastStat` to `null` (`change-watcher-service.ts:97-101`) and pokes
  an immediate stat round for all file watches on the host (`:102`, `:232-240`). `FileScreen`
  re-renders whenever its parent does, and the parent builds new `diffActions` arrays and
  `onViewDiff` closures on every render (`open-file-screens.tsx:54-61`), so a git status refresh
  or switching the active file re-renders all open `FileScreen`s. Besides wasted work, resetting
  `lastStat` means a change made exactly between two re-subscriptions is not reported (a small
  correctness gap, not only a performance one).

### 3.5 Other items checked

- Lists: tree, search and git lists use `FlatList` (`tree-browser.tsx:77-94`,
  `search-result-list.tsx:106`, `changed-file-list.tsx:91`, `changed-file-tree.tsx:72`). The tree
  supplies `getItemLayout` (`tree-browser.tsx:80`) which is good. `removeClippedSubviews={false}`
  (`:85`) is explicit; leaving it off is the safe default on Android. No change needed.
- Diff view uses a plain `ScrollView` (`src/ui-component/git/diff-screen.tsx:145-158`), so a very
  large diff renders all rows at once. Worth profiling with a large diff before changing.
- Caches are bounded: markdown image data URIs capped at 30 entries
  (`src/ui-component/markdown/markdown-image-source.ts:6`, `:34-36`), PlantUML results at 10
  (`constant.ts:143`, `src/ui-component/plantuml/use-plantuml-diagram-source.ts:56-58`). Note the
  image cache stores base64 data URIs, so 30 large images can still be tens of MB.
- Search is bounded (`constant.ts:183-186`: max 1 000 matches, batches of 50). Remote exec output is
  capped at 1 MiB with a 15 s server-side `timeout` (`constant.ts:179-182`,
  `src/business/service/remote-exec-service.ts:26-31`). File reads are chunked at 128 KiB with a
  2 MiB on-demand cap (`constant.ts:95-98`).
- Socket probe (F8): `ssh2-client-base.ts:214-217` always attaches `Ssh2Debug.probeSocket`, which
  adds a `data` listener counting bytes on every chunk for the life of the connection
  (`src/lib/ssh2-debug.ts:56-60`). Its only consumer is the handshake failure hint. Tiny cost per
  chunk, but unnecessary after `ready`.
- Network on startup: one silent GitHub release check on mount
  (`src/ui-component/app-update-context.tsx:51-53`) with a 10 s abort
  (`src/business/service/app-release-service.ts:22`, `constant.ts:9`). No periodic check. Fine.
- No wake locks, foreground services, background fetch, location, sensors or notifications: the
  manifest only declares INTERNET, storage, SYSTEM_ALERT_WINDOW, biometrics and VIBRATE
  (`android/app/src/main/AndroidManifest.xml:2-8`), and no keep-awake package is a dependency
  (`package.json`). The app does no work it is not allowed to; there is also no battery-state or
  power-save adaptation anywhere.
- One-shot `requestAnimationFrame` calls (`file-viewer.tsx:480`, `:564-565`) are scroll restore
  helpers, not loops.

## 4. Screen lock, background and resume behaviour

### 4.1 Current behaviour

Going to background:
- `ChangeWatcherService` sets `_isAppForegrounded = false` (`change-watcher-service.ts:207-212`).
  Only the file poll honours this flag. Directory poll timers, the inotify exec and the SSH
  keepalive are untouched.
- `ConnectionManagerService` ignores non-active states (`connection-manager-service.ts:116-121`).
  Sockets are not closed.
- React Native on Android stops delivering JS timers while the host activity is paused (the timing
  module pauses its frame callback on host pause) and fires overdue timers on resume. Socket data
  from the native TCP module is still delivered to JS. Net effect in background (to be confirmed
  with batterystats): polls and keepalives are mostly frozen, but inotify output still wakes the
  app, and the OS (Doze, app standby) will eventually cut network access, so the session dies
  silently.

Returning to foreground (both handlers fire on the same `change` event):

```plantuml
@startuml
participant "AppState" as AS
participant "ConnectionManagerService" as CM
participant "ChangeWatcherService" as CW
participant "SSH host" as H

AS -> CM : change(active)
AS -> CW : change(active)
CM -> H : stat("/") per connection (no timeout)
CW -> H : stat per focused file
CW -> H : stat per watched directory (root + expanded)
note over CW, H
  overdue JS timers (keepalive, polls,
  reconnect) also fire at the same moment
end note
alt session still alive
  H --> CM : ok
  H --> CW : mtimes, listDirectory if changed
else session dead (peer asleep, NAT dropped)
  CM -> CM : wait for keepalive failure\n(up to about 45-60 s) or probe error
  CM -> CM : _onProbeFailed: attempt = 0
  CM -> H : reconnect after 1 s, 2 s, 4 s ... 30 s
end
@enduml
```

Sources: `connection-manager-service.ts:107-121`, `:235-260`; `change-watcher-service.ts:207-250`.

Issues:
- Burst: on resume the app sends `1 + files + directories` SFTP requests at once, plus any overdue
  timers. For a tree with 10 expanded folders that is about 12 requests in the same instant. This is
  acceptable on its own but is duplicated by overdue directory and file poll timers that fire
  right after.
- Stale socket: `stat('/')` has no timeout (`ssh2-client-base.ts:140-151`). If the TCP session
  died while asleep without a FIN/RST, the probe hangs until `ssh2`'s keepalive gives up
  (15 s x 3, so 45 to 60 s). During that window user actions also hang, and the UI shows stale
  content.

### 4.2 When the laptop peer sleeps

- Detection while Turnstone is in the foreground: SSH keepalive, so 45 to 60 s
  (`constant.ts:193-194`).
- Retry aggressiveness: after loss, attempts at about 1, 2, 4, 8, 16 s, then every 30 s
  (`backoff-util.ts:7-9`). Each attempt to a sleeping host usually waits up to the 20 s
  `readyTimeout` (`constant.ts:195`), so the steady state is roughly one TCP connect attempt plus
  one secure store read every 50 s, indefinitely (`connection-manager-service.ts:275-290`).
- Directory and file watchers stop cleanly on transport close (`change-watcher-service.ts:620-635`)
  and restart on reconnect via `subscribeToReconnect` (`change-watch-use-case.ts:19-21`,
  `change-watcher-service.ts:188-205`). Good.
- While in background, the reconnect timers do not fire (JS timers paused), so the drain while
  unreachable is limited to the foreground. On resume, the overdue reconnect timer fires at once.

## 5. Proposals

Each proposal preserves current functionality unless a trade-off is stated.

### P1 (High, S): gate the directory poll on foreground and route focus

- Where: `change-watcher-service.ts:268-283`, `tree.tsx:378-406`, `tree.tsx:118-128`.
- Current: polls every 20 s whenever the tree route is mounted.
- Change: add an `isFocused: () => boolean` to `watchDirectories` (pass
  `() => isRouteFocusedRef.current`), and at the top of `_onDirectoryPollTimer` skip work if the
  app is not foregrounded or the route is unfocused. Better still, do not reschedule the timer at
  all in that case, and restart it from the `AppState` active handler (already present at
  `:213-215`) and from a focus callback.
- Savings: removes all directory poll traffic while the user reads a file, sits in git or search,
  or has the app in background. For a typical session this is most of the 33 requests per minute.
- Functionality: preserved. On refocus or resume the existing poke (`:227-229`) refreshes
  immediately, and mtime comparison catches changes that happened meanwhile.

### P2 (High, S): relax the directory poll when inotify is active

- Where: `change-watcher-service.ts:281-282`, `:295-303`, `constant.ts:26`.
- Current: 20 s poll continues even with a live `inotifywait`.
- Change: when `state.inotify !== null`, schedule the directory poll at a long safety interval
  (for example 120 s) instead of 20 s; keep 20 s only as the fallback when inotify is unavailable.
- Savings: about 6x fewer stat bursts on hosts with inotify (most Linux hosts).
- Functionality: preserved; inotify already drives near real-time refreshes. Trade-off: if
  inotify silently misses events (for example on network filesystems), detection falls back to
  up to 120 s instead of 20 s.

### P3 (High, S): stop inotify in background, restart on resume

- Where: `change-watcher-service.ts:207-216`, `:415-437`, `:470-482`.
- Current: exec stays open in background and streams events into JS.
- Change: in `_onAppStateChange`, on non-active call `_stopInotify` for every host and also clear
  the dir and file timers; on active call `_ensureInotify` plus the existing poke.
- Savings: no JS or radio wakeups from remote filesystem churn while backgrounded; one fewer
  channel kept open.
- Functionality: preserved; the resume poke compares directory mtimes and reloads changed
  directories. Trade-off: one extra `exec` per resume.

### P4 (Medium, S): stop the file poll timer instead of skipping work

- Where: `change-watcher-service.ts:252-266`, `:335-347`.
- Current: timer reschedules every 5 s while any file is open, even when nothing is focused.
- Change: only reschedule when at least one watch passes `isPollingActive`; restart from the
  `AppState` active handler and when a file screen becomes active (the `FileViewer` can call a
  `notifyFocus` that triggers `_pokeFilePoll`).
- Savings: up to 12 JS wakeups per minute while browsing the tree or other routes with files open.
- Functionality: preserved.

### P5 (Medium, S): stable `isFocused` for the file watch

- Where: `file-screen.tsx:89-91`, `file-viewer.tsx:632-659`, `open-file-screens.tsx:54-61`.
- Current: watch is torn down and re-created on every `FileScreen` re-render.
- Change: keep `props.isActive` in a ref inside `FileScreen` and pass a `useCallback` with empty
  deps that reads the ref (or read `isFocused` through a ref inside `FileViewer` and drop it from
  the effect dependencies). Optionally memoise `diffActions` per path and wrap `FileScreen` in
  `React.memo` so git status updates do not re-render every open file.
- Savings: removes redundant `getTransport` calls, subscribe churn and immediate stat bursts on
  every parent render; also fixes the missed-change window caused by resetting `lastStat`.
- Functionality: preserved (improved).

### P6 (High for memory, M): limit live WebViews for hidden open files

- Where: `open-file-screens.tsx:120-134`.
- Current: every open file stays mounted with its WebView.
- Change: keep the last N active files mounted (for example 3, LRU) and render the rest as
  lightweight placeholders that mount on activation. Persist scroll position (already partly
  handled by the restore anchor in `file-viewer.tsx:514-520`) so switching back restores the view.
- Savings: memory roughly proportional to the number of open files beyond N; lower risk of the
  process being killed in background and the cold start plus SSH handshake that follows.
- Trade-off: switching to a file outside the LRU window re-reads and re-renders it (one SFTP read
  and WebView load).

### P7 (Medium, S): resume probe with a timeout and gated, jittered reconnect

- Where: `connection-manager-service.ts:107-121`, `:235-260`, `:275-296`; `backoff-util.ts:4-10`.
- Current: probe has no timeout; reconnect loop unbounded, not gated, no jitter.
- Change:
  1. Wrap the resume `stat('/')` in a short timeout (for example 5 s). On timeout, disconnect the
     transport and reconnect immediately. This turns a 45 to 60 s hang after wake into about 5 s.
  2. When the reconnect timer fires and `AppState.currentState !== 'active'`, do not connect;
     mark the entry as pending and reconnect from `handleAppActive`.
  3. Add +/- 20% jitter to `backoffUtil.delayMs`.
  4. After about 10 consecutive failures, raise the cap (for example 120 s) or stop and show a
     "Host unreachable, tap to retry" state; `_retryConnectionNow` (`:140-147`) already provides
     the user-initiated retry path.
- Savings: faster recovery after phone or laptop sleep, and far fewer futile TCP plus secure store
  attempts while a laptop sleeps for hours with the app open on screen.
- Functionality: preserved; trade-off in item 4 is slower automatic recovery after a long outage,
  mitigated by the existing immediate retry on any user action.

### P8 (Low, S): coalesce resume work

- Where: `connection-manager-service.ts:116-121`, `change-watcher-service.ts:207-216`.
- Change: have the change watcher wait for the connection manager's probe result before poking
  (for example subscribe to a "probe ok" event), so a dead session does not trigger a burst of
  doomed stats, and clear overdue poll timers in the background handler so they do not fire on
  resume in addition to the poke.
- Savings: fewer requests on every resume; avoids work against a dead socket.
- Functionality: preserved.

### P9 (Low, S): detach the socket probe after handshake

- Where: `ssh2-client-base.ts:214-217`, `ssh2-debug.ts:56-70`.
- Change: remove the `data` listener on `ready` (keep it only until the handshake completes, its
  only consumer).
- Savings: one listener call per socket chunk for the session lifetime. Small.
- Functionality: preserved.

### P10 (Low, M): optional low-power mode

- Where: `constant.ts:25-29`, `constant.ts:193-194`.
- Change: when Android battery saver is on (via a small native check or `expo-battery` if added),
  multiply poll intervals by 3 and raise keepalive to 30 s.
- Trade-off: slower change detection while battery saver is on. New dependency if `expo-battery`
  is used.

## 6. Phased implementation plan

1. Phase 1 (quick wins, about 1 day): P1, P3, P4, P5, P9. All local to the change watcher, two
   screens and the SSH client; covered by existing contract tests around the services.
2. Phase 2 (connection robustness, about 1 day): P7, P8, P2. Add contract tests for timeout, gated
   reconnect and jitter bounds.
3. Phase 3 (memory, 1 to 2 days): P6, then profile the diff `ScrollView` with a large diff.
4. Phase 4 (optional): P10.

## 7. Measuring before and after

Use a release build (`pnpm android-release`), since the dev client and Metro add their own
traffic and the `ssh2` debug logger is enabled only in dev (`ssh2-debug.ts:26-28`).

Scenarios (record each for 10 minutes, same host, same expanded tree with about 10 folders):
1. Tree screen open, idle, foreground.
2. A file open, user on the git route, idle, foreground.
3. App backgrounded with a project open while a script touches files in a watched directory
   every few seconds.
4. Laptop peer put to sleep with Turnstone in the foreground.
5. Phone locked for 15 minutes, then unlocked (time to fresh tree, number of requests).

Tools:
- Android Studio Profiler, Energy and CPU: count JS thread wakeups and network events per minute
  in scenarios 1 to 4.
- Network Inspector or `adb shell dumpsys netstats`: bytes and packet counts per scenario.
- `adb shell dumpsys batterystats --reset`, run scenario, `adb bugreport`, then Battery
  Historian: mobile radio active time, wakeups, CPU time per UID.
- `adb shell dumpsys meminfo com.turnstoneapp` (package from `app.json:8`) with 1, 5 and
  10 open files, to size P6.
- React Native perf monitor (dev menu) for JS and UI frame rates during resume.
- React DevTools Profiler: count `FileScreen` and `FileViewer` commits when git status refreshes
  or the active file changes, to confirm P5.
- Optional instrumentation: a dev-only counter in `ChangeWatcherService` logging stats issued
  per minute, compared before and after.
