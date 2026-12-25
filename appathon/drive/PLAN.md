# web10 Drive: what is next

Built 25 December 2026 and tested on a local web10 node; not deployed. How it
works is in [README.md](README.md).

## Done

- Drive: folders, search, filters, stars, Trash, upload, download, grid and list.
- Notes, Board, Sheets, Slides, Docs, PDF, Vector, CAD and Video save to web10,
  keep history and reopen.
- Sharing by name and by link, copies, two-tab protection, posting to Social.

## Before other people use it

1. Deploy the 6.56.1 API fix first, or turning off a link does nothing.
2. Set up the `drive.` and `craft.` addresses. Confirm the content policy there.
3. Open and save 20 real files each in Sheets, Slides and Docs. If more than 2
   lose data or look badly wrong, stop and rethink that editor. So far only small
   files made by the tests have been tried.
4. Try it on real phones, Safari and Firefox. ArtCraft editors are cramped at
   375px, so phones get a download-or-copy card first.

## Next

- The nine tools under **More tools** do not save to Drive. Each needs a working
  save hook and a real save-and-reopen test before it moves over.
- Deleting forever removes the records, but the node may keep uploaded bytes.
- Sharing whole folders.
- An assistant contract: read files, and suggest edits as a copy to review.

## Later, only if people ask

Several editors per file, comparing and merging, live co-editing, and handing a
file to a new owner.
