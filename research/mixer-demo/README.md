# Two-node mixer test

Does the server mixer give each server the share the reader set? This runs the social app's own
mixer code against two separate web10 nodes with their own databases and signing keys. One
reader, with an account only on node A, follows people on both.

```sh
WEB10_MIXER_DEMO=1 python3 research/federation-demo/run.py
```

Needs local Docker and Bun. It takes about ten minutes and removes everything it starts. Set
`WEB10_LAB_NET=11.252.78` if another lab is already using the default `11.252.77` network.

## Result, 1 January 2027: passed

[Raw results](evidence/2027-01-01/results.json). Node A's posts have four likes each and node B's
have one. Sorted by score alone, B gets none of the first 100 posts.

| B's share | B's posts on pages 1 to 5 | Of 100 |
|---|---|---|
| 0% | 0, 0, 0, 0, 0 | 0 |
| 1% | 0, 0, 1, 0, 0 | 1 |
| 10% | 2, 2, 2, 2, 2 | 10 |
| 25% | 5, 5, 5, 5, 5 | 25 |
| 50% | 10, 10, 10, 10, 10 | 50 |
| 90% | 18, 18, 18, 18, 18 | 90 |

- No post appeared twice, and each node's own order was kept at every setting.
- **Reopening:** 20 feeds reopened from a saved position (after each of four pages, at five
  settings) matched the feed that was never closed.
- **Node down:** with B stopped, the page where it failed was 5 posts short. The next two were
  full, from A, with an error naming B. When B returned, the same saved position gave B its 15
  of 60 posts.
- **Removal:** after one author on B removed the reader, none of that author's posts appeared,
  though the reader's token was still valid. B still filled its share from others.
- A group the reader was refused entry to never showed up.
- B asked A to certify the reader's token once in the whole run.

## The earlier failure

The first run stopped with "resuming changed the feed". Its log does not say why, and it has not
happened again: the same test passed unchanged on the next run, then this stricter one passed.

- **Likely cause, not proven:** a source that fails to answer leaves a page short, and the test
  reported that as a changed feed. That run was on a heavily loaded machine. The test now stops
  and names the source instead.
- **Ruled out on this engine:** scores that change between reads. One million scores were
  identical with compiled and interpreted expressions and with different block sizes.

No mixer code was changed.

## Limits

One laptop, one reader, 120 readable posts per node, one run of the stricter test. Page times are
in the raw results but are not a speed measurement. Certificates come from a test authority.
