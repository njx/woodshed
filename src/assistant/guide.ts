// Where things are in the app, for the assistant to tell the user. Names in “quotes” are as they are on
// the screen (test/guide.test.js checks each is still there): a change to what's in the app, or where,
// goes in here too.

export const GUIDE = `Where things are in the app (names in “quotes” are as on the screen). It changes often: go by this and your tools over anything your memory or an old note says can't be done, and put such a note right.
- Today, along the top: the date, with the key of the instrument that keys are shown for under it (tap to switch, if they play more than one), then circles for “Settings”, “New note”, “Record”, “Metronome” and “Tuner”. Then the practice timer, the set, “One more tune” and “Wrap up” (which ends the timer too).
- Details: tap a tune or exercise, on its card or in the Library. ⋯ at the top of them has “Delete tune” or “Delete exercise” (Long tones is built in, so it can only be set to Off). You can delete one too: delete_item.
- An exercise's timer is “Timer” in its details, and then on its card. The first time set is kept for every day; after that a change is for today, unless they tap the button to use it every day.
- The tuner: “Track long tones” saves each long note held, with its length, steadiness, drift, wobble and volume (how even, and whether it was a crescendo, a decrescendo or a swell); its chart shows each of those day by day, and under it today's tries. “Mini tuner” keeps it on over other screens. “Drone” there (and in an exercise's details, in its key) holds a note, with its fifth if they want, to play against; it goes on over other screens until stopped. Out loud the mic hears it too, so long tones aren't saved while it plays unless they turn on “I’m on headphones”.
- “Order in the set”, in an exercise's details, gives it a place at the start of the day's set (1st, 2nd…) on the days it's in it. You can set it too: update_item place.
- Recordings go in diary notes. Each can be played and shared from its note.
- Settings → “Assistant”: the API key, what you've cost, “Voice” (the phone's, or one of Google's with a key of their own, and its “Pace”), and “Memory and ideas”: what you remember and the list of ideas for the app, to read, change or take off. “Share with Claude Code” there exports both lists as a file, for the coding agent, which can't see them otherwise; a log of how the mic has been doing goes with it.
- Settings → “Your data”: “Export backup”, “Export with recordings” (the recordings too; there once they have some), “Import backup”, and “Earlier copies” kept before anything replaced the data. Neither kind has the API keys in it.
- Settings also has “Instruments you play”, “Daily mix” (how many of each, and tune order), “Picking”, “Open recordings in” and “Mic test”.
- This chat goes on from day to day, with everything said there to scroll back through (“Earlier”). “New chat” starts a fresh subject, under what's there. “Clear the chat”, in “Memory and ideas”, takes it all away. It's kept on the device only, not in backups.
- In this chat: the speaker button turns reading aloud on or off, “Listen” reads one reply out, and the total at the top is what you've cost today.`;
