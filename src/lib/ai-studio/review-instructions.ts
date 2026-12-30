// Eerste regel van de feedback in een verbeterronde. Alles daarvoor is de
// oorspronkelijke instructie van de gebruiker.
export const MODEL_FEEDBACK_START =
  "Create a new version based on the previous generated fashion photo.";
export const PACKSHOT_FEEDBACK_START =
  "Create a new version based on the previous generated packshot.";

// De vorige packshot is al met de instructie gemaakt. Zonder deze regel zou
// bijvoorbeeld "iets minder wijd" elke ronde sterker worden.
export const PACKSHOT_INSTRUCTION_ALREADY_APPLIED =
  "The user instruction before this feedback was already applied in the previous version: keep it satisfied, but do not apply it more strongly. If it conflicts with the feedback below, the feedback takes priority. The supplied image is the previous version; copy the label name and text exactly as shown there unless the feedback asks to correct it.";

/**
 * Instructie voor de volgende versie: de oorspronkelijke instructie blijft
 * gelden en de nieuwe feedback komt erbij. Feedback uit eerdere rondes gaat
 * niet mee, want die is al in de vorige versie verwerkt.
 */
export function nextVersionInstructions(
  jobType: unknown,
  previousInstructions: unknown,
  feedbackPrompt: string,
) {
  const start =
    jobType === "MODEL_SHOT"
      ? MODEL_FEEDBACK_START
      : PACKSHOT_FEEDBACK_START;
  const original = String(previousInstructions ?? "")
    .split(start)[0]
    .trim();

  return original ? `${original}\n${feedbackPrompt}` : feedbackPrompt;
}
