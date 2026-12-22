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

**School template**

A reusable set of **Generation settings** for a school, independent of any particular school’s people and roster records.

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

**Simulation clock**

The current date in a **Roster simulation**. Advancing it brings scheduled **Roster scenarios** due in order.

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

**Primary school**

The school whose student population includes a student for headcount purposes.

**Visiting student**

A student with a concurrent **School membership** outside their **Primary school**. A visiting student occupies a seat in each **Section** they attend there.

**Course**

A subject of study, such as Algebra I, that a school can offer in multiple **Sections**.

**Course catalog entry**

A reusable district definition of a **Course**, including its subject and default **Grade eligibility**.

**Academic session**

A dated part of a school calendar, such as a school year, semester or grading period. An academic session can contain shorter sessions.

**Course offering**

A school’s plan to teach a **Course** in an **Academic session**, including its **Sections** and enrollment rules. It can draw on a **Course catalog entry** or define a local course.

**Instructional category**

The purpose a **Course** serves at a school, such as classroom core, departmental core, related arts or intervention. Courses in the same subject can serve different purposes.

**Section**

One class within a **Course offering**, with its own roster of students and teachers.

**Homeroom**

A **Section** that groups students for attendance or other administrative purposes. A **Cohort** can stay together for instruction whether or not it has a homeroom.

**Cohort**

A group of students from one or more grades who stay together across designated **Sections**. A cohort retains its identity when teachers or courses change.

**Student-driven generation**

Generation in which a school's student count determines the population available for **Class enrollments**.

**Course-driven generation**

Generation in which each grade at a school has one **Population source**. Other **Courses** draw from the resulting student population.

**Population source**

The **Cohorts**, single **Course**, or group of **Courses** that establishes a grade’s distinct student count. Only students in that grade count toward its population.

**Class size**

The number of students in a **Section**, excluding teachers. A class size can be specified as an exact count, a target average across **Sections**, or an allowed range.

**Grade eligibility**

The set of grades whose students may enroll in a **Course**.

**Grade weights**

Relative preferences for how students from eligible grades are represented in a **Course**.

**Enrollment requirement**

A rule for a grade that makes a **Course** required or optional, or specifies how many **Courses** each student must take from a group.

**Course load**

The number of **Courses** that count toward a student’s academic program. A scheduled **Section** such as homeroom can be excluded from this count.

**Student program**

A set of participation and enrollment rules that can change the usual grade-level schedule for participating students, such as reading intervention or accelerated mathematics.

**Meeting pattern**

The days and periods when a **Section** meets during its term, including any repeating rotation.

**Bell schedule**

The periods and breaks in a school day, with times when specified. A school can follow different schedules on different days of a rotation.

**Teaching assignment**

A responsibility to teach particular **Sections** over a given time. A teacher can hold several assignments and several teachers can share a section.

**Teaching workload**

The demands of a teacher’s combined **Teaching assignments**, measured in sections, instructional periods and distinct courses to prepare.

**Shared teacher**

One teacher with concurrent **Teaching assignments** at more than one school in the district.

**Teaching scope**

The school or set of schools where a teacher may hold **Teaching assignments**. It places no restriction on the teacher’s other roles.

**Teaching qualifications**

The subjects a teacher is qualified to teach, independent of their current **Teaching assignments**.

**Generation plan**

The resolved student population, staffing, **Sections**, student placements and scheduling details for a proposed **Baseline roster**.

**Generation recipe**

The portable instructions for reproducing a **Generation plan** and its **Baseline roster**, including versions, seeds, **Generation settings**, overrides and locked assignments.

**Locked assignment**

A placement or teaching responsibility that must stay fixed when other parts of a **Generation plan** are recalculated.

**Academic pathway**

A sequence of **Courses** that guides a student’s course selection across school years.

**Class enrollment**

A dated association between a user and a **Section** at a school, with a role in that section.

**School transfer**

A student’s move between schools in the same district, changing their school membership and **Class enrollments** while keeping the same user identity.

**Staff role**

A staff member’s dated role at a school or district, such as teacher or site administrator.

**Grade advancement**

A student’s move to the next grade level while retaining their user identity.

**Feeder school**

A school from which students normally progress to one or more destination schools as they advance grades.

**School-year rollover**

The transition to a new academic year, including student progression, staffing, new admissions and placement in new **Sections**.

**Temporary leave**

A period when a staff member steps away from duties while retaining their employment relationship. **Teaching assignments** and access can change independently during leave.

**District departure**

The end of a student’s or staff member’s membership in the district. Their roles and **Class enrollments** end, and their user access is disabled.

**Graduation**

A **District departure** for a student who completes their final grade.

**Disabled user**

A user whose record remains in the roster with access curtailed.

**Access-only change**

Enabling or disabling a user while preserving their roles and **Class enrollments**.

**Exchange profile**

The rules for representing a **Roster snapshot** for a receiver, including course ownership and identity, class selection, dates, period labels and optional metadata.

**District inbox**

The private location where a receiver accepts roster exports from one district.

**District SFTP account**

The identity a district uses to upload exports to its **District inbox**. It has no access to any other district’s files.

**Receiver SFTP account**

The identity a receiving application uses to list and download files across **District inboxes**. It cannot change or remove files.

**Delivery attempt**

One attempt to send a saved roster export to a **District inbox**. Successful delivery means the complete ZIP reached the inbox. The receiver’s import outcome is a separate observation.

**Bulk export**

A OneRoster CSV ZIP representing the included records as of one **Roster snapshot**. Every reference in the package resolves to a record in that package.

**Bulk omission test**

An importer test using a complete **Bulk export** that deliberately excludes a previously published record so the receiver’s deletion behavior can be observed.

**Record deletion**

An explicit removal from the next **Roster snapshot** that also removes dependent records and repairs remaining references. Removed IDs remain reserved, and the removals appear in the corresponding **Delta export**.

**Delta export**

A OneRoster CSV ZIP containing timestamped changes between a preceding **Roster snapshot** and a later one. Additions and updates, including ended enrollments, are active rows. Explicit removals are marked `tobedeleted`.
