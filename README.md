# Midnight Toast

Pick people from your WhatsApp contacts. They get your New Year's message at midnight.

## Start it

You need a computer (Windows, Mac or Linux) with [Node.js](https://nodejs.org) 20 or newer. The LTS download is fine.

1. On this repository's GitHub page, press *Code > Download ZIP*, then unzip it somewhere permanent, like Documents.
2. **Windows:** double-click `start.bat`. If Windows warns you, choose *More info*, then *Run anyway*.
   **Mac:** open Terminal, type `bash ` with a space after it, drag `start.command` into the window and press Enter.
   **Linux:** run `bash start.command`.
3. A page opens in your browser. Scan the code with WhatsApp on your phone: *Settings > Linked devices > Link a device*.

The first start downloads about 40 MB. If the page does not open, go to http://127.0.0.1:2027.

## Before the big night

1. Press **Send it to me right now as a test**. It should show up in your chat with yourself.
2. Do one full trial: tick **You**, set the time two minutes ahead, lock it in and wait.
3. Pick your people, check the names, and lock them in.

If **This computer** does the sending, then at midnight it must be on, plugged in, online, with the lid open and the app's
window still running. If it was asleep, the messages go out when it wakes, up to 6 hours late. After that they are marked
"Not sent" and nothing goes out by itself.

If **WhatsApp** does the sending, do a trial first: tick **You** or a willing friend, set the time 15 minutes ahead, lock it
in and close the app. Only rely on it if that message arrives.

## Good to know

- This is not an official WhatsApp app. It links as an extra device, the way WhatsApp Web does, using the open source
  [Baileys](https://github.com/WhiskeySockets/Baileys) library. WhatsApp's terms do not allow unofficial apps or bulk
  messaging, and it can restrict accounts for it. Stick to people you really talk to.
- Your login, contacts and messages stay in the `data` folder. Anyone with that folder can use your WhatsApp, so never share it.
  Git ignores that folder, so it is not uploaded with the code.
- When you are done, press **Unlink WhatsApp**, then delete the folder.

## For developers

`npm test` runs the tests. `node server.js --demo` runs the page with made-up contacts and sends nothing.
