# Midnight Toast

Pick people from your WhatsApp contacts. They get your New Year's message at midnight.

There are two versions of the same app. Use one of them, not both.

- **Android phone:** does everything on the phone itself. Android 8 or newer.
- **Computer:** Windows, Mac or Linux. The computer sends the messages.

There is no iPhone version, because iPhones do not let an app like this wake up and send at a set time.

## Start it on Android

1. Get `midnight-toast.apk` onto your phone and open it. It is not in the Play Store, so Android asks you to allow installs
   from the app you opened it with, and may warn that it does not know the developer.
2. Open Midnight Toast and allow notifications.
3. Type your WhatsApp number, starting with the country code, and press **Get my code**.
4. In WhatsApp: *three-dot menu > Linked devices > Link a device > Link with phone number instead*. Enter the code.
5. Back in Midnight Toast, press **Allow it** so Android does not put the app to sleep.

In Brazil, Indonesia, Singapore and Thailand, Android makes you wait 24 hours before installing an app from an unregistered
developer, and Google plans the same for other countries during 2027. Start early.

You will see a small alarm clock icon once messages are lined up. That is the app's alarm, five minutes before the time. It
makes no sound. Do not *Force stop* the app in Settings, because that deletes the alarm. Some phones (Xiaomi, Oppo, Vivo,
Huawei, some Samsungs) have an extra battery setting for each app: set Midnight Toast to *Unrestricted* or allow *Autostart*.

## Start it on a computer

You need [Node.js](https://nodejs.org) 20 or newer. The LTS download is fine.

1. On this repository's GitHub page, press *Code > Download ZIP*, then unzip it somewhere permanent, like Documents.
2. **Windows:** double-click `start.bat`. If Windows warns you, choose *More info*, then *Run anyway*.
   **Mac:** open Terminal, type `bash ` with a space after it, drag `start.command` into the window and press Enter.
   **Linux:** run `bash start.command`.
3. A page opens in your browser. Scan the code with WhatsApp on your phone: *Settings > Linked devices > Link a device*.

The first start downloads about 40 MB. If the page does not open, go to http://127.0.0.1:2027.

## Before the big night

1. Press **Send it to me right now as a test**. It should show up in your chat with yourself.
2. Do one full trial: tick **You**, set the time two minutes ahead, lock it in and wait. On a phone, make it 10 minutes ahead,
   lock the screen and leave it alone, so the alarm gets tested too.
3. Pick your people, check the names, and lock them in.

If **This phone** does the sending, it must be switched on, charged and online at midnight. The screen can be off.

If **This computer** does the sending, then at midnight it must be on, plugged in, online, with the lid open and the app's
window still running.

If the phone or computer was off or asleep, the messages go out when it wakes, up to 6 hours late. After that they are marked
"Not sent" and nothing goes out by itself.

If **WhatsApp** does the sending, do a trial first: tick **You** or a willing friend, set the time 15 minutes ahead, lock it
in and close the app. Only rely on it if that message arrives.

## Good to know

- This is not an official WhatsApp app. It links as an extra device, the way WhatsApp Web does, using the open source
  [Baileys](https://github.com/WhiskeySockets/Baileys) library. WhatsApp's terms do not allow unofficial apps or bulk
  messaging, and it can restrict accounts for it. Stick to people you really talk to.
- On Android, your login stays in the app's private storage and is left out of backups.
- On a computer, your login, contacts and messages stay in the `data` folder. Anyone with that folder can use your WhatsApp, so never share it.
  Git ignores that folder, so it is not uploaded with the code.
- When you are done, press **Unlink WhatsApp**, then delete the app or its folder.

## For developers

`npm test` runs the tests. `node server.js --demo` runs the page with made-up contacts and sends nothing.

`android/build.sh` builds the Android app: the same server, running on Node for Android inside a background service, with
the page in a WebView. The first build makes a signing key (`android/signing.keystore` and `signing.properties`). Git
ignores both. Keep them, because Android only accepts updates signed with the same key.
