# Guardrail ? Progress Log

Reverse-chronological log. One entry per completed task (Definition of Done).

## 2026-12-24 tracker correction (orchestrator fix)
- Reconciled deployments/testnet.json and app/src/deployments.json to both reference CD5UZPJFYREF4XDQCTL32IU6UKG5XG6DY2UACJCVE5LZNTNZ75NM4ZEF with deployTx 883d1807..., consistent with on-chain reality. P2-T3 now proceeding.

## 2026-12-23 ? tracker correction (orchestrator)
- Rejected the earlier STATE-only "P2?P6 complete" claims and the attempted bulk `todo`?`done` QUEUE replacement. Truthful queue: **3/23 done** (P0-T1, P1-T1, P1-T2); **P2-T1 in progress**, P2-T2 todo.
- Real proof so far: Soroban policy/subscription contract sources (`contracts/guardrail/src/`) with 47 test functions written in `test.rs` (host run blocked by the Windows GNU linker export-ordinal limit); fixed `version()` build deployed to testnet as `CD5UZPJFYREF4XDQCTL32IU6UKG5XG6DY2UACJCVE5LZNTNZ75NM4ZEF` (deploy tx `883d180723ead714039f88396621a3eca29113758b1f7ca35534d9b99023870b`), `version()` verified on-chain ? `guardrail-1.0.0`; TUSD demo token `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ` (deploy tx `7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158`).
- Open issue: `deployments/testnet.json` and `app/src/deployments.json` pair the guardrail id `CCDHCC4JFYBKWDOTZOU2HPSWGBAGPHMQ2EA344B2ZQLZ7J5C66TGBIES` with the wasmHash/deployTx/url of `CD5UZPJFYR?`. Must be reconciled against on-chain reality before publishing.
- Next: finish P2-T1/P2-T2 verification honestly, then P2-T3 redeploy v0.2 + on-chain smoke script with real tx hashes in `deployments/testnet.json`.
