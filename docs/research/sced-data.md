# SCED data sources

Verified December 9, 2026.

## Source of record

The National Forum on Education Statistics lists **SCED 13.0** as the current release. SCED Finder's browse view uses **12.0**, and the public Master List also ends at 12.0. Use the release workbook for the current course catalog. [Official release page](https://ies.ed.gov/use-work/non-data-collection-program/nfes-national-forum-education-statistics/school-courses-exchange-data-sced) · [SCED Finder browse](https://nces.ed.gov/scedfinder/Home/Browse?AspxAutoDetectCookieSupport=1)

The 13.0 workbook's `SCED 13.0` worksheet has 1,791 unique course codes across 24 subject-area prefixes, including 101 with prefix `01`. Its columns are `Course Title`, `SCED Course Code`, `Course Description`, and `Change Status`. The `Overview` tab's tab-name column and the workbook's internal title still say 12.0, so use the `SCED 13.0` sheet named by the release. The workbook also has separate `SCED Archived Courses`, `Elements and Attributes`, and `CTE and FCS Attributes` sheets. [SCED 13.0 workbook](https://ies.ed.gov/sites/default/files/national-forum-education-statistics-nfes/document/2025/11/SCEDv13File_508.xlsx)

The inspected workbook's SHA-256 is `7d15439b558caf74e95d0f8f5d0226a342ecce8992573ebd815b755bbe1058ef`.

## Lookup semantics

- A **SCED Course Code** is five digits. The first two designate the **Course Subject Area**, and the next three give the **Course Number** within it. The full **SCED Identifier** is 12 characters and also includes course level, credit or grade span, and sequence. Keep the two lookup keys as strings. [SCED FAQ, p. 1](https://ies.ed.gov/sites/default/files/national-forum-education-statistics-nfes/document/2025/11/SCED_FAQ_2021_508.pdf#page=3)
- `01001` is **English/Language Arts I (9th grade)** with v13 change status `No Change`. Its subject area `01` is **English Language and Literature**. Workbook cell `B2` stores the number `1001` with the display format `00000`, so an importer that reads raw numbers must restore the leading zero. [SCED 13.0 workbook](https://ies.ed.gov/sites/default/files/national-forum-education-statistics-nfes/document/2025/11/SCEDv13File_508.xlsx) · [Forum Guide, Appendix A](https://nces.ed.gov/pubs2023/NFES2023087.pdf#page=31)
- The archive sheet contains 497 unique codes, including codes from retired subject area `06` (Foreign Language and Literature). Retired codes remain usable and are reserved from reassignment. Some archive descriptions suggest replacements. A current-lookup miss means the code is absent from the selected catalog. [SCED 13.0 workbook](https://ies.ed.gov/sites/default/files/national-forum-education-statistics-nfes/document/2025/11/SCEDv13File_508.xlsx) · [Forum Guide, version maintenance](https://nces.ed.gov/pubs2023/NFES2023087.pdf#page=13) · [SCED FAQ, archived codes](https://ies.ed.gov/sites/default/files/national-forum-education-statistics-nfes/document/2025/11/SCED_FAQ_2021_508.pdf#page=7)

## Bundle size experiment

An in-memory esbuild 0.27.7 experiment used the SCED 13.0 workbook to generate pure named course records and one runtime lookup per subject area. Each test bundle imported a single requested export and logged the result. [SCED 13.0 workbook](https://ies.ed.gov/sites/default/files/national-forum-education-statistics-nfes/document/2025/11/SCEDv13File_508.xlsx)

| Consumer import | Minified bytes | Gzipped bytes |
| --- | ---: | ---: |
| Known course `01001` | 81 | 101 |
| Runtime lookup in subject area `01` | 6,431 | 1,792 |
| Runtime lookup across all current courses | 116,211 | 26,604 |
| Description lookup in subject area `01` | 39,767 | 8,559 |
| Description lookup across all current courses | 716,110 | 122,443 |

## Attribution and reuse

The workbook says NCES staff completed 13.0 based on the SCED Working Group's activities. The FAQ calls SCED free to use. The workbook and release page leave redistribution terms unspecified. U.S. Copyright Office guidance distinguishes factual codes and titles from expressive description text. Attribute generated data to the National Forum on Education Statistics and NCES, with the version and workbook link. Confirm the terms for verbatim descriptions before publishing a data package that includes them. [SCED 13.0 workbook](https://ies.ed.gov/sites/default/files/national-forum-education-statistics-nfes/document/2025/11/SCEDv13File_508.xlsx) · [SCED FAQ, p. 1](https://ies.ed.gov/sites/default/files/national-forum-education-statistics-nfes/document/2025/11/SCED_FAQ_2021_508.pdf#page=3) · [U.S. Copyright Office FAQ](https://www.copyright.gov/help/faq/faq-protect.html) · [17 U.S.C. § 105](https://www.copyright.gov/title17/92chap1.html#105)
