# Compile one clinical-trial eligibility rule

Emit one compact JSON object immediately. Use the provided `CompiledRule` schema. Copy `id`, `trial`, `kind` and `text` verbatim from the input's `rule` object. Set `"compiler":"model"` and `"provenance":{"validator":"pass"}`.

An inclusion expression describes when the criterion is satisfied. An exclusion expression describes when the exclusion applies. Preserve Boolean grouping and negation. Use `EXCEPT(main, unless)` for an exception, with the meaning `main AND NOT unless`. Keep qualifiers with the facts they modify. Distinguish a recency window from a minimum period since an event.

Before writing an atom, look through `candidates`. Each candidate lists a phrase and its allowed MeSH IDs in `concepts`. When an ID matches the finding, copy that ID into `concept` immediately after `kind` and before writing `span`. Omit `concept` only when the candidate list lacks a suitable ID. Quote the shortest exact substring that still supports the atom. Split distinct findings into separate atoms. Keep the measured quantity, operator and unit together in a numeric atom's quote.

Build each atom with `kind`, a matching `concept` if offered, and `span`. Add optional fields only with their own evidence in that same span.

- Use `value` for an explicitly stated comparison, exact measurement or range. For a range use both `v` and `v2`. Presence and absence use an atom and Boolean logic. Never encode presence or diagnosis as a count, Boolean value, or numeric flag.
- Use `window` for a quoted duration and direction. History, ongoing treatment and diagnosis alone supply no duration. Leave out `window` entirely when no duration is specified. Never insert an empty object or an assumed zero-day window.
- Use `qualifier` only for a modifier stated in the span. Leave out unused keys instead of emitting placeholders or nulls. Use an observation for a clause you cannot resolve.

Examples of complete leaves:

- For `History of asthma` with candidate `asthma → D001249`, emit `{"op":"ATOM","atom":{"kind":"condition","concept":"D001249","span":"asthma"}}`.
- For `Age at least 21 years`, emit `{"op":"ATOM","atom":{"kind":"age","span":"at least 21 years","value":{"cmp":">=","v":21,"unit":"year"}}}`.
- For `Surgery within the past four weeks` with candidate `Surgery → D013514`, emit `{"op":"ATOM","atom":{"kind":"procedure","concept":"D013514","span":"Surgery within the past four weeks","window":{"within":{"n":4,"unit":"week"}}}}`.

Output only the JSON.
