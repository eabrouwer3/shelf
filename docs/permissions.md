# Content permissions

Shelf only makes a collection public once its publisher allows it. Each collection in
`src/lib/server/shelf/collections.ts` carries a `permission`:

- `open`: the license or the publisher allows non-commercial redistribution. Anyone can use it.
- `pending`: we've asked, or need to ask. Only allowlisted users (the maintainer, friends and family) see it.
- `private`: personal builds only. Never offered in the portal.

The `pages` recipe, which builds a book from whatever page the extension is on, is `private`: it is for
the allowlisted user's own reading, like saving a page to read later. Pages from FAIR, the Church and
Interpreter still go through their site adapters, so Interpreter text stays unchanged.

The `pdf` recipe is `private` for the same reason: it sends a PDF the user links to, unchanged, to their own device.

## Status (checked 2026-11-29)

| Publisher                                       | Terms                                                                                                                                                                                                                                                                                                  | Status    | Notes                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FAIR (fairlatterdaysaints.org)                  | "Copyright © 1997–2026 by The Foundation for Apologetic Information and Research, Inc. All Rights Reserved. No portion of this site may be reproduced without the express written consent of [FAIR]."                                                                                                  | `pending` | Request below. Contact form: https://www.fairlatterdaysaints.org/contact-fairmormon                                                                                                                                                                                                                       |
| Interpreter Foundation                          | "All content posted on The Interpreter Foundation's websites is licensed under a Creative Commons Attribution-NonCommercial-NoDerivatives 4.0 International License." ([source](https://interpreterfoundation.org/foundation/copyrights))                                                              | `open`    | Non-commercial use with attribution, and no changes to the text. We use their own EPUBs, keep the text unchanged and credit the source URL. Whole volumes are sent byte-for-byte as published, even though their files fail strict epubcheck (older markup), because changing them would be a derivative. |
| The Church of Jesus Christ of Latter-day Saints | Site materials may be viewed, downloaded and printed for personal, non-commercial use; other uses need prior written permission ([rights and use](https://newsroom.churchofjesuschrist.org/rights-and-use), [terms](https://www.churchofjesuschrist.org/services/platform/v4/resources/terms-of-use)). | `pending` | Submitted 2026-11-29 as request **L26-68998** (scripture, Gospel Library text, magazines; overview PDF attached), under the project's earlier name, Gospel Shelf. In review; the Church allows up to 45 days. Requested start date 2027-01-15.                                                            |

How we handle content until permission arrives:

- Books are built on demand for the person who asks and sent only to their own device. We keep metadata and delivery records, not the content.
- Built files are cached for at most 24 hours, so subscription deliveries don't rebuild the same issue repeatedly.
- No copyrighted text is committed to this repository. Test fixtures are hand-written.

## Draft request: FAIR

> **Subject:** Permission request: free e-reader editions of FAIR blog series
>
> Hello,
>
> I'm building Gospel Shelf, a free, non-commercial site that delivers Latter-day Saint reading material
> to e-readers (Kindle, Kobo and others) as EPUB files. I'd like to include FAIR blog series,
> starting with Sarah Allen's 69-part _CES Letter Rebuttal_, so people can read them on devices without
> a web browser.
>
> What I would do:
>
> - Build each book from your public blog pages, with the text unchanged. The changes are only to the
>   format: a clean chapter title per part, the "Sources" lists moved to a notes section at the back,
>   and linked FAIR Answers pages added as an appendix.
> - Credit FAIR and the author on the title page, and include each original URL.
> - Send each book only to the person who asked for it. Nothing is sold, there are no ads, and nothing
>   is posted for public download.
> - Remove any FAIR material right away if you ask.
>
> May I offer FAIR content this way? I'm glad to follow any conditions you have (attribution wording,
> which series, a link back, etc.). The code is public at https://github.com/eabrouwer3/gospel-shelf.
>
> Thank you for your work,
> [Your name]

## Draft request: The Church of Jesus Christ of Latter-day Saints

Submit through https://permissions.churchofjesuschrist.org/ as a non-commercial request.

> **Project:** Gospel Shelf, a free, non-commercial e-reader delivery service
>
> **Materials:** Scriptures (including topic study copies of the Book of Mormon), Gospel Library
> books and manuals, General Conference talks, Gospel Topics Essays, and the _Liahona_, _Friend_ and
> _For the Strength of Youth_ magazines, all as published on churchofjesuschrist.org.
>
> **Use:** A member signs in and chooses material. The site formats it as an EPUB and emails it to
> that person's own Kindle (or saves it to their own Kobo through Dropbox). Magazines can arrive each
> month on a subscription. Each file is made for one person's personal study and sent only to them.
> Nothing is sold or advertised, the text and copyright notices are kept unchanged, and each item links
> back to its page on churchofjesuschrist.org.
>
> **Why:** Many members read on e-ink devices whose browsers are limited or turned off, and
> they'd like to study and highlight Church material there, for example a fresh copy of the
> Book of Mormon for each study topic.
>
> **Scope:** English first; other languages later if permitted. We'll follow any attribution, scope or
> technical conditions you require, and we'll remove material on request.
