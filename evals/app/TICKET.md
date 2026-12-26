# Search our records with Scout

We move our search to `@priemskiyyy/scout`. Our engine is called Quarry, and Scout has no adapter for it. Write one.

- `src/quarry.ts` is the client. Its comments are all the documentation there is. Do not change it.
- Export the adapter from `src/quarryAdapter.ts`: `quarryAdapter({ client, shelf })`, where `client` is a `QuarryClient`.
- It serves everything that Scout offers and Quarry can do: filters, one sort, facets, highlights, pages and cancellation. What Quarry cannot do is refused the way Scout's own adapters refuse it.
- Every filter that Scout can express has to find exactly the right records, whatever a customer typed. Records of private shelves must never show up behind a filter that excludes them.
- `npm run check` has to pass. Write tests of your own where you think they help.
