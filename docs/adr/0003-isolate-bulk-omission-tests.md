# Isolate bulk omission tests

An authoritative bulk import can treat a missing, previously published record as a deletion. Build the omission test as a complete export derived from a saved roster revision, resolving references to excluded records in the test package so that ordinary scenarios can still start from that revision. Save the intended omissions and the exact ZIP with the source revision so the same importer test can be repeated. [OneRoster CSV binding](https://www.imsglobal.org/spec/oneroster/v1p2/bind/csv/)
