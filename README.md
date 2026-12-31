# LIVE Quiz

Game shows for your TikTok LIVE: a **Quiz**, **Catchphrase** and **Survey Says**, for one person or 100, on their own or in teams. Viewers play by typing in chat. In the quiz they type **A, B, C or D**: LIVE Quiz reads the chat, counts everyone's first answer, gives a point to everyone who's right, and shows the questions, answers and leaderboard on your stream.

It's a separate little app, not part of GameCast, and it runs entirely on your computer.

## Start it

- **Mac:**
  1. Unzip **LIVE Quiz for Mac.zip** and drag **LIVE Quiz** into Applications.
  2. Open it. The first time, macOS says it can't check it for malicious software. Click **Done**, then go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to LIVE Quiz. On older macOS you can right-click the app → **Open** instead.
  3. It has no window or Dock icon of its own. It just opens the host page in your browser.
- **Windows:** double-click **LIVE Quiz.exe**. If SmartScreen appears, click **More info** → **Run anyway**.

The host page opens in your web browser at http://localhost:4848.

**Closing it:** close the host page's tab (or Chrome), or click **Quit**. LIVE Quiz stops a few seconds later. If the quiz is on your stream, Chrome asks before it closes the page. Refreshing the page is fine. If an older version is still running when you open a new one, the new one closes it and takes over.

**Updates:** when there's a new version, a message appears at the top of the host page before or after a quiz. Click **Update now** and it's done in a few seconds; your questions and scores are kept. You can also check by hand under **Set up → Updates**.

**Half screen:** the host page is made to sit beside TikTok's chat. Everything you need while live fits on half a screen without scrolling.

## One-time set-up in TikTok LIVE Studio

1. On the host page, type your TikTok username and press **Connect**. It waits and connects by itself once you go LIVE.
2. In TikTok LIVE Studio, click **+** next to **Sources**, choose **Link**, and paste `http://localtest.me:4848/overlay`.
   Tick **Custom resolution** and type **1080** wide by **1920** tall. Without this TikTok draws the quiz small and stretches it, which looks blurry.
   (LIVE Studio says "localhost" isn't a proper link. localtest.me is a free public name that always points back
   to the computer it's typed on, so it reaches LIVE Quiz on this computer. The overlay fits whatever size the Link source is.)
3. Right-click the Link source → **Full screen**, and keep it at the top of the Sources list so it sits above your camera.

The **Set up** tab shows the size TikTok LIVE Studio is really using, and a warning appears if it's too small to be sharp.

The overlay's background is see-through, like TikTok's gift and follower alerts. Only three things ever show on top of your camera:
- the **Top 5** leaderboard;
- the **question box**;
- the **Final results** at the end.

Long names are cut short with "…" so they never run off the screen.

### Moving and resizing the widgets — pick one way

**A. In LIVE Quiz (easiest).** Keep the single Link source above.
1. On the host page, under **Set up**, there's a phone-shaped preview.
2. Drag a box to move it, and drag its white corner to make it bigger or smaller. Your stream changes as you drag.
3. The shaded areas show roughly where TikTok puts its own bar, comments and buttons on viewers' phones. Keep the quiz clear of them.

**B. In TikTok LIVE Studio.** Instead of the single address, add each widget as its own **Link** source, then move and resize each one in TikTok LIVE Studio like any other source:
- `http://localtest.me:4848/overlay?widget=board` for the Top 5;
- `http://localtest.me:4848/overlay?widget=question` for the question box (and How to play);
- `http://localtest.me:4848/overlay?widget=final` for the Final results.

Each widget fills its source's width, so make each source roughly the shape of its widget. Give the question box some spare height above it: the "✋ Holly answered" pop-ups appear there.

## Choosing a game

Pick **Quiz**, **Catchphrase** or **Survey Says** at the top of the **Play** tab. It's the same overlay for all of them, so nothing changes in TikTok LIVE Studio. Each game has its own rounds, teams, options and leaderboard, and keeps its scores when you switch. The big button always does the next step.

### Catchphrase

Emojis or a picture hide behind squares that come off one at a time, and chat types what it is.
- **Rounds:** make as many as you like (movies, songs, memes…). Each has its own number of squares, speed, time and points. Emojis can be hidden behind squares or shown straight away.
- **Pictures:** press **+ Pictures** and pick several at once, drop them on the round, or paste one. The file name becomes the answer. GIFs keep moving.
- **Lots of emojis at once:** one per line, like `🦁👑 = The Lion King`.
- **Points:** worth less as squares come off. A guess is worth what the puzzle was worth on *that viewer's* screen, so stream delay doesn't matter.
- **Who scores (Options):** by default, the first right answer starts a 10-second countdown for everyone else to lock theirs in, because chat can see the answer. You can also choose everyone in time, or only the first few.
- **Start the timer as soon as a puzzle is shown (Options):** skips the separate Start button. Off by default.
- While playing you can pause, uncover a square, give a letter, or **Accept** a guess that should have counted.

### Survey Says

A question with up to 10 hidden answers, each worth points. Three ways to play, under **Options**:
- **Shout-outs:** an answer flips when somebody types it. Everyone who typed it before they could have seen it flip scores it too.
- **Everyone answers, then you flip the board:** best with a big crowd.
- **Team turns, with strikes:** a team's most typed answer is its guess.

The points in the surveys that come with it are made up; edit them or add your own.

### Teams

Each game has a **Teams** tab. Choose how many teams (2 to 50), the most people in each (or no limit), their names and colours, whether people are shared out evenly (they type **JOIN**) or choose (they type the team's name or number), and whether a team's score is the total or the average. Latecomers go into the smallest team. When the teams are full, extra people play for themselves.

**Spelling:** small mistakes, missing "the", capitals and "is it…" are all fine, but *Toy Story 2* is never taken for *Toy Story 3*.

## Running a quiz

The host page has two tabs: **Play** (what you use while live) and **Set up** (connecting, adding the overlay, where it sits, quiz settings, testing).

**Play** shows a live preview of what viewers see, the question on screen, and one big green button that always does the next step (Space does the same):
1. **Show “How to play”**: the rules, while people join.
2. **Show question 1**: the question on its own, so you can read it out. Nothing typed yet counts.
3. **Start timer**: the answers A, B, C, D appear under the question and the countdown starts.
4. When the timer hits zero, no more answers are let in (*Time's up!*).
5. **Reveal answer**: the right one lights up, with the percentages and who got it right.
6. **Next question**, and so on, then **Show final results 🏆** when the questions run out.

Only each viewer's **first** answer to a question counts, and only a message that is just the letter counts, so typing every letter (or "abcd") can't win.

**🎲 Tie-breaker (every game):** switch it on and, if anyone in the top 3 has the same points at the end, the big button plays a tie-breaker before the final results. Only the people who are level are listened to: each types a number from 1 to 1000 (their first one counts, and no two can have the same), then a random number is spun on screen and the closest takes the place. Two ties are played one after the other, the lowest place first. With teams on, anyone in the level teams can guess and the team's closest counts. Points don't change, only the order. To finish early, press **Tie-breaker now**.

**⭐ Double points round:** switch it on and every question you show while it's on is worth double; viewers see **2× POINTS** on the question. Switch it off to go back to normal.

**Stream delay:** viewers see your stream a few seconds late, so their timer reaches zero after yours. Answers sent before *their* timer hit zero still count for that many seconds (6 by default, under Settings); the Reveal button is ready as soon as that's done.

**◀ Back** steps back through the same screens. Going back never takes points away or gives them twice. Going back from a question that's on screen cancels it and throws its answers away; you can show it again later.

Underneath are the **Questions** (add, edit, reorder, or **Show** any one straight away) and the **Leaderboard** (with − / + to fix a score). You can also turn the Top 5 on stream on or off, show How to play or the final results, or hide the quiz at any time.

**Look:** *Plain* (the usual one, easy to read), *Purple* or *Christmas*, under **Set up → Look**. It changes the quiz on your stream and the host page.

If people are tied at the end, ask a **Number** question (tie-break): the closest guess wins.

**Fair-play rules:**
- Only a viewer's first answer counts.
- Speed doesn't matter.
- If you mark the wrong answer as right, change it after the reveal and the scores fix themselves.
- You can also give or take points by hand in the Scores list.

Questions, settings and scores are saved in **Documents/LIVE Quiz**, so closing the app doesn't lose anything. **Download** saves the scores as a spreadsheet. **Start a new quiz** clears the scores and keeps the questions.

**Test before you go live:** open the **Set up** tab and use **Pretend 25 viewers answer**.

## Good to know

- Reading TikTok chat uses the open-source [tiktok-live-connector](https://github.com/zerodytrash/TikTok-Live-Connector). It is **not an official TikTok service**, so a TikTok change can stop it working until it's updated.
- It only *reads* chat. It never posts, and it doesn't need your TikTok password.
- If it keeps saying "rate limit", a free Euler Stream key (under **Set up → Advanced**) raises the limit.

## Developing

```
npm install
npm start          # runs from source
npm run build      # Windows: dist/windows/LIVE Quiz.exe
node scripts/build-mac.mjs   # on a Mac: dist/LIVE Quiz for Mac.zip (GitHub Actions does both on every push)
```

**Publishing an update:** raise the version in package.json, commit, run `node scripts/build-public.mjs`, wait for the Build in LIVE-Quiz-Updates to go green, then `node scripts/publish-update.mjs --notes "What's new"`. Updates are signed with `%USERPROFILE%\.gamecast-keys\live-quiz-update-key.pem`: back it up. If it's lost, installed copies can't be updated and everyone has to download the app again.

Licence: AGPL-3.0-only (because tiktok-live-connector is AGPL). The overlay fonts Sora and Inter are under the SIL Open Font License 1.1.
