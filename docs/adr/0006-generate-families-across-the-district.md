# Generate families across the district

Creating new adults for every student inflates the adult population and prevents siblings from sharing an identity for the same parent. The generator will preserve configured school and grade counts, group students across the district into families using seeded weights or explicit compositions, and create each adult once with a separate family relationship to each applicable student. Keep the precise relationship internally because a OneRoster role describes a user at an organization and cannot distinguish that adult's relationships to individual students.

Persist stable family IDs, compositions and individual relationships in roster snapshots so later arrivals and dated changes can refer to the same family. Reuse an existing staff user when that person is also a parent. A change to one role must preserve the person's other responsibilities.

Give each generated student in realistic mode one primary family and allow adults to belong to multiple families. A shared adult alone cannot establish family boundaries when importing a roster, so preserve known links and allow missing membership information to remain unspecified.

Family membership alone creates no exported relationship. Derive family roles at each school from the distinct roles required by explicit student–adult links. This lets siblings have different contacts and lets one teacher act as a parent and a guardian at the same school.
