# OneRoster

This project works with OneRoster data and uses synthetic districts to test ingestion.

## Language

**OneRoster CSV file set**

A **Manifest** and the OneRoster data files supplied with it. The file set can contain only the **Manifest** when there are no updates.

**Manifest**

The `manifest.csv` control file. It declares the OneRoster version and whether each standard data file is absent or supplied in bulk or delta mode.

**Bulk file**

A OneRoster data file representing the authoritative set of records for that file. Its rows leave `status` and `dateLastModified` blank. References to OneRoster records resolve within the **OneRoster CSV file set**.

**Delta file**

A OneRoster data file carrying timestamped record changes. Its rows use `active` or `tobedeleted` and can reference records already held by the receiver.

**Receiver snapshot**

The OneRoster records held by a receiving application at a given point in time. A **Delta file** can refer to records in this snapshot.

**District profile**

The saved setup for a simulated district, including its schools and **Generation settings**.

**Generation settings**

The rules and values used to create a **Baseline roster** and new records during later **Roster scenarios**. District settings override defaults, school settings override district settings, and explicit values for an individual record take precedence.

**Baseline roster**

The first **Roster snapshot** for a district, generated from its **District profile** or established from an existing roster.

**Roster snapshot**

An immutable record of the district’s complete roster at a particular revision, together with the **Generation settings** and **ID allocation history** at that revision.

**ID allocation history**

The set of `sourcedId` values already assigned in a district’s history, including those belonging to removed records.

**Roster scenario**

A set of changes for one district that share an **Effective date**. All changes succeed together and produce one new **Roster snapshot**, or none take effect.

**Roster simulation**

A reproducible sequence of **Roster scenarios** starting from a **Baseline roster**, with the **Generation settings** and expected roster changes for each step. Alternative sequences can branch from any **Roster snapshot**.

**Effective date**

The date on which the changes in a **Roster scenario** take effect in the simulated district.

**Family**

A district-wide group of related students and adults who may attend different schools or live in different households. Students in a family can share some, all, or none of the same adult contacts.

**Primary family**

The **Family** a student belongs to for sibling grouping. An adult may belong to several families without making all their children members of the same primary family.

**Family composition**

The pattern of shared and individual adult relationships within a **Family**, such as a single parent or a blended family.

**Family relationship**

The connection between one adult and one student in a **Family**. The same adult can be a parent to one student and a stepparent to another.

**Guardianship**

Whether an adult is a guardian of a particular student. A **Family relationship** such as grandmother does not by itself establish guardianship.

**School membership**

A person’s dated role at a school as a student, staff member, parent, guardian, or relative. A person can have multiple roles at multiple schools, with or without **Class enrollments**.

**Course**

A subject of study, such as Algebra I, that a school can offer in multiple **Sections**.

**Section**

A particular offering of a **Course** at a school. Each section corresponds to one OneRoster class and has its own roster of students and teachers.

**Class enrollment**

A dated association between a user and a **Section** at a school, with a role in that section.

**School transfer**

A student’s move between schools in the same district, changing their school membership and **Class enrollments** while keeping the same user identity.

**Staff role**

A staff member’s dated role at a school or district, such as teacher or site administrator.

**Grade advancement**

A student’s move to the next grade level while retaining their user identity.

**District departure**

The end of a student’s or staff member’s membership in the district. Their roles and **Class enrollments** end, and their user access is disabled.

**Graduation**

A **District departure** for a student who completes their final grade.

**Disabled user**

A user whose record remains in the roster with access curtailed.

**Access-only change**

Enabling or disabling a user while preserving their roles and **Class enrollments**.

**Bulk export**

A OneRoster CSV ZIP representing the included records as of one **Roster snapshot**. Every reference in the package resolves to a record in that package.

**Bulk omission test**

An importer test using a complete **Bulk export** that deliberately excludes a previously published record so the receiver’s deletion behavior can be observed.

**Record deletion**

An explicit removal from the next **Roster snapshot** that also removes dependent records and repairs remaining references. Removed IDs remain reserved, and the removals appear in the corresponding **Delta export**.

**Delta export**

A OneRoster CSV ZIP containing timestamped changes between a preceding **Roster snapshot** and a later one. Additions and updates, including ended enrollments, are active rows. Explicit removals are marked `tobedeleted`.
