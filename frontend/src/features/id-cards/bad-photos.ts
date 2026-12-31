import { idCardsApi, type IdCardData } from "./api";
import { checkPhoto } from "./check-photo";
import { PhotoError } from "./shrink-photo";

/** The cards whose stored photo must not be printed, with what is wrong with it. A few photos at a time. */
export async function findBadPhotos(cards: IdCardData[]) {
  const bad: { card: IdCardData; problem: string }[] = [];
  for (let i = 0; i < cards.length; i += 6) {
    await Promise.all(
      cards.slice(i, i + 6).map(async (card) => {
        try {
          const photo = await idCardsApi.photoDataUrl(card.id);
          if (!photo) bad.push({ card, problem: "The photo could not be loaded." });
          else await checkPhoto(photo);
        } catch (err) {
          // No connection, or a browser that cannot check: no card is bad, the whole run stops with that reason.
          if (!(err instanceof PhotoError && err.aboutPhoto)) throw err;
          bad.push({ card, problem: err.message });
        }
      }),
    );
  }
  return bad;
}
