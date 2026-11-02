# Phrase status updates — 3 November 2026

## User journey and scope

Ahmed requested inspection and repair of the Phrase status-update request without retranslating files. Completed Lingotrust runs should update the corresponding existing Phrase jobs, while metadata failures must not discard a valid translated download. No external plan was used.

## Root cause

`POST /api2/v1/projects/{projectUid}/jobs/setStatus` returned HTTP 400 because the payload used `status` instead of `requestedStatus`. The service explicitly reported that `requestedStatus` could not be null. The client hid the error with `.catch(() => null)`.

The client now sends `requestedStatus` and propagates request failures. The pipeline catches those metadata errors at the delivery boundary, logs the project and reason, and preserves the completed file. Default COMPLETED and explicitly requested DELIVERED values are covered.

## TDD evidence

- RED command: `node --test test/tms-status.test.js`. Four tests executed and failed for the intended behavior: wrong payload field, hidden rejection, and failed delivery after a surfaced metadata error. Checkpoint: `36a1a13`.
- GREEN: the same four tests passed after the fix. Checkpoint: `9c00d46`, branch `codex/lingotrust-status-update`.
- Full suite: `node --test --experimental-test-coverage test/auth.test.js test/filenames.test.js test/pipeline.test.js test/tms-pretranslation.test.js test/tms-status.test.js`. All 45 tests passed.

| Guarantee | Evidence | Result |
|---|---|---|
| Default and explicit statuses use Phrase's `requestedStatus` field | Two client request tests | PASS |
| HTTP/API failures reach the caller | Error-propagation test | PASS |
| A failed metadata update is logged while the completed translated download remains ready | Isolated pipeline integration test with disposable data and a simulated provider | PASS |
| Existing translated job and project change from NEW to COMPLETED without translation | Guarded live verification on original-deck project `Ryv7qUCdqaXS2BYBs1kge7` | PASS |
| Source bytes and translated text remain unchanged | SHA-256 comparisons before/after metadata update | PASS |
| Deployed source matches the tested files; health, authentication and metadata remain available | Source read-back and post-restart checks | PASS |

V8 coverage exercised all reported ranges in the changed `setJobsStatus` helper (three calls; all ranges nonzero), and the new pipeline catch was exercised. Whole-repository line coverage is 55.16%; the broader pre-existing coverage gap was not expanded into unrelated work.

## Live verification and deployment

The existing translated synthetic job was first used to verify the corrected payload: its job and project became COMPLETED. The original 12-slide PowerPoint's existing job `efQUS0KBh2SMjW9X13BcGd` then changed from NEW to COMPLETED, and project `Ryv7qUCdqaXS2BYBs1kge7` also became COMPLETED. Source-file hashes and canonical translated-text hashes matched before/after. Request guards prohibited project creation, job upload and pretranslation; zero translation requests were sent. Exports were used only to compare existing output content.

The two changed backend files were deployed through the authenticated cPanel session and read back in full. Both matched the staged tested source. The app was restarted. Production health, sign-in and authenticated metadata returned HTTP 200; read-only checks confirmed both verified projects/jobs remained COMPLETED. The original file was not uploaded or translated again during this task.

No new live translation was submitted as a post-deployment test, in accordance with the user's constraint. Future-upload integration is covered by the tested request, the simulated pipeline test, and deployed-source equality. Rollback copies and detailed request/hash evidence are at `D:/Work/AI-Backup/Misc/Lingotrust_Status_2026-11-03/`.
