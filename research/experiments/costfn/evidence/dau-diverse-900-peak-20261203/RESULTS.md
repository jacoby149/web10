# 900-reader peak replay: preparation complete, API startup refused

The 32-vCPU Atlanta guest with a `mem=32G` ceiling completed the full
900-reader reference and native tally preparation at **14:12:06 UTC on
3 December**. The verified 900-packet archive was reused and the engine
banked the new reader-scope proof. The working volume had about 37 GiB
free at recovery. Neither the adjusted cutoff nor available disk space
prevented the run from reaching API startup.

## Why it stopped

The API worker refused to boot during the delivery-refresh stage, before
serving traffic. Its restored fanout build did not classify the wider
group domain. A comparison of the 900-reader cell bundle against the exact
failed worker's build showed **11,537 unclassified groups out of 14,194**,
affecting all 750 added readers; the original 150 had no missing groups.
The bundle's host, task, and canonical copy hash matched. Indexed scope
preparation certifies the tallies; it does not extend the separate fanout
classification and reader furniture the API needs to serve those scopes.

**No burst offers, live response parity, drain verdict, or timed metadata
receipt verdict.** A successor needs to certify the expanded fanout domain
and prove real API boot and new-reader serving on a bounded preflight before
another peak run. Do not skip the startup guard or silently use fallback.

## Recovery and custody

The guest powered off at its existing timer. It was powered back on only
to recover evidence, without rerunning the API or workload. Private state,
native query-log parts, and the completed tally tables were transferred
cold and verified off-host. The tally archive does not by itself certify
restore or reuse on a new host. SHA-256:

- Private state: `a150dbe38680f0db0878b4ac6ded3cee6c63d886c61face4a6857f4d372ae250`
- Native query log: `0197bd9285c4447f4464fda705dbfd21f01c91c15848836a7d7975dee667effc`
- Cold tally parts: `2facffebd8059f58b8637c75d0e1ad0346563ef591e0f72da5ebcb6b2c3b69bd`

Owned cleanup verified at **05:18 UTC on 4 December**. The guest and
temporary volume were removed; the sealed source was retained detached.
Estimated compute through deletion was **$19.48**, excluding storage and
including powered-off time; not an invoice. No new lease is open.
