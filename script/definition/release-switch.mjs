// Compare-and-set on a monotonically increasing revision rejects stale plans after rollback.
export function switchSQL(from, to, revision, deployed=[1,2], type="requisition") {
  if (typeof type !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(type) || ![from,to].every(Number.isSafeInteger) || ![from,to].every(v=>deployed.includes(v)) || from===to ||
      !Number.isSafeInteger(revision) || revision<1 || revision>=2147483647) throw Error('Invalid release switch')
  return "UPDATE erp_document_release SET active_version="+to+",revision=revision+1 "+
    "WHERE document_type='"+type+"' AND active_version="+from+" AND revision="+revision+";\nSELECT ROW_COUNT();"
}
