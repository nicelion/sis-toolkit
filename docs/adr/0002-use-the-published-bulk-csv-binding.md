# Use the published bulk CSV binding

The existing library and CLI ZIP format has consumers and includes legacy user columns. The harness uses a dedicated OneRoster 1.2 bulk ZIP path so it can test receivers with the published roster headers and manifest. The file picker includes required dependencies and builds the manifest from the files actually written to the ZIP.
