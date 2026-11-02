# Single pretranslation per uploaded file — 2 November 2026

Journeys and acceptance criteria were derived from Ahmed's report of PowerPoint files completing in Phrase without becoming downloadable in Lingotrust Translate. No external plan was used.

## Problem and behavior

The affected AI project template has `preTranslateOnJobCreation: true`. `processFile` explicitly starts AI pretranslation with overwrite enabled after import. Both triggers therefore run for the same new job. Production logs contain six 30-minute async timeouts. A controlled synthetic hosted run reproduced the discrepancy: project `4hAp3QkPfwo114AcezEWn9` and its job became COMPLETED/DELIVERED while explicit PRE_TRANSLATE request `1903624884` still had a null async response.

`LiveTmsClient.createJob` now reads the new project's pretranslation preferences, disables only its automatic-on-import trigger, verifies that the update took effect, and only then uploads the file. The existing explicit pretranslation, export, safety checks and quota behavior remain in the pipeline. The shared Phrase template and existing customer projects are not modified by this application change.

## RED and GREEN

- RED: `node --test test/tms-pretranslation.test.js` executed nine tests, all failed for the intended missing behavior. The primary reproducer observed two translation starts instead of one. Checkpoint: `95ff556`.
- GREEN: the same target passed all nine tests after the 19-line fix. Full suite plus coverage passed all 41 tests. Checkpoint: `9c11a29` on `codex/lingotrust-single-pretranslation`.
- Full validation command: `node --test --experimental-test-coverage test/auth.test.js test/filenames.test.js test/pipeline.test.js test/tms-pretranslation.test.js`.

| Guarantee | Test | Type | Result |
|---|---|---|---|
| Import and explicit translation start exactly one translation | `tms-pretranslation.test.js`, first test | Client/service integration | PASS |
| Other project preferences and binary upload bytes are preserved | Second test | Unit/integration | PASS |
| An already disabled trigger is not rewritten | Third test | Unit | PASS |
| Failed settings reads, unknown/null settings, failed updates or ineffective updates prevent upload | Remaining six cases | Unit/error paths | PASS |
| Authenticated upload, real Phrase translation, 100% completion, Arabic PowerPoint download and delivery statistics work together | `local-acceptance.cjs` and `smoke.cjs` in the incident evidence directory | API end-to-end with real provider and disposable local account/data | 9 checks PASS |

The successful local end-to-end run took 15,556 ms, produced Arabic text, and observed exactly one PRE_TRANSLATE request for its project (`t3eqFB6N0RmfraNh0wICx9`). The first local acceptance attempt had already completed and downloaded successfully, but its statistics assertion assumed the wrong API response shape; the harness was corrected to use `byDate[].jobs`, then the complete test was rerun successfully. This was not a product failure.

## Coverage and limits

V8 coverage exercised every reported range/branch in the changed `createJob` function (9 invocations; all 9 ranges had nonzero counts). Changed-function coverage is 100%. Whole-repository coverage is 44.97% lines / 57.97% branches; the broader pre-existing coverage gap was not expanded into unrelated work.

No frontend source changed. Translation/layout quality of the recovered customer decks was not asserted by these tests. A synthetic PowerPoint was used for real-provider API acceptance. Ahmed approved one-file hosted deployment and restart, which were completed. Post-deployment production acceptance passed nine checks in 23,463 ms with one observed PRE_TRANSLATE request.

On 3 November 2026 the original 2,506-word customer PowerPoint was uploaded from the production browser UI using Premium AI, English to Arabic. Its newly created project had automatic-on-import disabled and one observed PRE_TRANSLATE request. The browser reached 100%, Ready and Download. App run `96ccd963-4837-42b5-bc3f-a54816bed59c` returned completed/100/ready; its visible download URL returned HTTP 200 and a 1,186,957-byte Arabic PowerPoint. All 320 ZIP entries passed decompression, size and CRC checks; the presentation has 12 slides and 13,960 Arabic characters. Matching delivery statistics were verified. Screenshot and result: `original-ui-download-ready.png`, `original-ui-run.json`, and `Verified/` in the incident directory.

The browser download-event tool did not capture a completed event, so the download was validated through the same authenticated application URL. The visible completed page was left open. This validates delivery and file integrity, not linguistic or visual-layout quality across all documents.

Detailed evidence and rollback artifact: `D:/Work/AI-Backup/Misc/Lingotrust_Incident_2026-11-02/`.
