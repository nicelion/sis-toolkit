export const flags = [false, true] as const;
export const options = flags.flatMap(allowUnorderedHeaders =>
  flags.flatMap(ignoreUnknownHeaders =>
    flags.map(allowMissingOptionalHeaders => ({
      allowUnorderedHeaders, ignoreUnknownHeaders, allowMissingOptionalHeaders
    }))
  )
);
