
let token: { value: string; expires: number } | undefined;

async function accessToken() {
  if (token && token.expires > Date.now()) {
    return token.value;
  }

  const clientId = process.env.TWITCH_CLIENT_ID;
  const secret = process.env.TWITCH_CLIENT_SECRET;

  if (!clientId || !secret) {
    throw new Error("Missing Twitch credentials");
  }

  const response = await fetch(
    "https://id.twitch.tv/oauth2/token",
    {
      method: "POST",
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        grant_type: "client_credentials",
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`Twitch token HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    access_token: string;
    expires_in: number;
  };

  token = {
    value: data.access_token,
    expires:
      Date.now() +
      Math.max(0, data.expires_in - 60) * 1000,
  };

  return token.value;
}

type IgdbRating = {
  id: number;
  name: string;
  first_release_date?: number;
  alternative_names?: { name: string }[];
  cover?: { image_id: string };
  aggregated_rating?: number;
  aggregated_rating_count?: number;
  rating?: number;
  rating_count?: number;
};

type IgdbCover = {
  id: number;
  game?: number;
  image_id: string;
};

type IgdbOptions = {
  coverArtUrl?: string | null;
  releaseDate?: Date | string | null;
  originalTitle?: string;
  manualOverride?: boolean;
};

const FIELDS = [
  "id",
  "name",
  "first_release_date",
  "alternative_names.name",
  "cover.image_id",
  "aggregated_rating",
  "aggregated_rating_count",
  "rating",
  "rating_count",
].join(",");

function normalize(title: string) {
  return title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^the\s+/, "")
    .replace(/\s+/g, " ");
}

function compact(title: string) {
  return normalize(title).replace(/\s/g, "");
}

function escapeQuery(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/[\r\n]/g, " ");
}

function score(n?: number) {
  return typeof n === "number" &&
    Number.isFinite(n) &&
    n >= 0 &&
    n <= 100
    ? n
    : null;
}

function count(n?: number) {
  return typeof n === "number" &&
    Number.isInteger(n) &&
    n > 0
    ? n
    : null;
}

function extractCoverId(url?: string | null) {
  if (!url) return null;

  try {
    const parsed = new URL(url);

    if (parsed.hostname !== "images.igdb.com") {
      return null;
    }

    const match = parsed.pathname.match(
      /\/([a-zA-Z0-9_]+)\.(?:jpg|jpeg|png|webp)$/i,
    );

    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function getReleaseYear(
  date?: Date | string | null,
) {
  if (!date) return null;

  const year = new Date(date).getUTCFullYear();

  return Number.isFinite(year) ? year : null;
}

function getIgdbYear(game: IgdbRating) {
  if (!game.first_release_date) return null;

  return new Date(
    game.first_release_date * 1000,
  ).getUTCFullYear();
}

function titleMatches(
  game: IgdbRating,
  titles: string[],
) {
  const names = [
    game.name,
    ...(game.alternative_names ?? []).map(
      (entry) => entry.name,
    ),
  ];

  return names.some((name) =>
    titles.some(
      (title) => compact(name) === compact(title),
    ),
  );
}

function yearMatches(
  game: IgdbRating,
  expectedYear: number | null,
) {
  const actualYear = getIgdbYear(game);

  if (expectedYear == null || actualYear == null) {
    return true;
  }

  return Math.abs(expectedYear - actualYear) <= 1;
}

async function igdbRequest<T>(
  endpoint: string,
  body: string,
): Promise<T[]> {
  const response = await fetch(
    `https://api.igdb.com/v4/${endpoint}`,
    {
      method: "POST",
      headers: {
        "Client-ID": process.env.TWITCH_CLIENT_ID!,
        Authorization: `Bearer ${await accessToken()}`,
        "Content-Type": "text/plain",
        Accept: "application/json",
      },
      body,
      cache: "no-store",
    },
  );

  if (!response.ok) {
    throw new Error(
      `IGDB ${endpoint} HTTP ${response.status}`,
    );
  }

  return (await response.json()) as T[];
}

function extractRatings(game: IgdbRating) {
  return {
    igdbCriticScore: score(game.aggregated_rating),
    igdbCriticCount: count(game.aggregated_rating_count),
    igdbCommunityScore: score(game.rating),
    igdbCommunityCount: count(game.rating_count),
  };
}

function matched(
  title: string,
  game: IgdbRating,
  method: string,
) {
  const ratings = extractRatings(game);

  const hasRatings =
    ratings.igdbCriticScore !== null ||
    ratings.igdbCommunityScore !== null;

  console.log(
    `[${method}] ${title} -> ${game.name} (IGDB #${game.id})`,
  );

  if (!hasRatings) {
    console.log(`[MATCHED BUT NO RATINGS] ${title}`);
  }

  return ratings;
}

export async function fetchIgdbRatings(
  title: string,
  options: IgdbOptions = {},
) {
  const titles = [
    ...new Set(
      [title, options.originalTitle].filter(
        (value): value is string => Boolean(value),
      ),
    ),
  ];

  const expectedYear = getReleaseYear(
    options.releaseDate,
  );

  const coverId = extractCoverId(
    options.coverArtUrl,
  );

  // METHOD 1: Match through existing IGDB cover art.
  // Explicit manual title overrides take precedence.

  if (coverId && !options.manualOverride) {
    const covers = await igdbRequest<IgdbCover>(
      "covers",
      `fields id,game,image_id;
       where image_id = "${escapeQuery(coverId)}";
       limit 50;`,
    );

    const gameIds = [
      ...new Set(
        covers
          .map((cover) => cover.game)
          .filter(
            (id): id is number =>
              typeof id === "number" &&
              Number.isInteger(id) &&
              id > 0,
          ),
      ),
    ];

    if (gameIds.length > 0) {
      const games = await igdbRequest<IgdbRating>(
        "games",
        `fields ${FIELDS};
         where id = (${gameIds.join(",")});
         limit 50;`,
      );

      const validMatches = games.filter(
        (game) =>
          titleMatches(game, titles) &&
          yearMatches(game, expectedYear),
      );

      if (validMatches.length === 1) {
        return matched(
          title,
          validMatches[0],
          "MATCHED BY COVER",
        );
      }

      console.log(
        `[COVER NOT VERIFIED] ${title}`,
      );
    }
  }


  // METHOD 1B: Match using the IGDB slug.

  const slug = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (slug) {
    const slugMatches = await igdbRequest<IgdbRating>(
      "games",
      `fields ${FIELDS};
      where slug = "${escapeQuery(slug)}";
      limit 10;`,
    );

    if (slugMatches.length === 1) {
      const game = slugMatches[0];

      const sameCover =
        coverId != null &&
        game.cover?.image_id === coverId;

      const sameTitle = titleMatches(game, titles);

      if (
        sameTitle &&
        (sameCover || yearMatches(game, expectedYear))
      ) {
        return matched(
          title,
          game,
          "MATCHED BY SLUG",
        );
      }

      console.log("[SLUG VALIDATION FAILED]", {
        requestedTitle: title,
        matchedTitle: game.name,
        expectedYear,
        actualYear: getIgdbYear(game),
        expectedCover: coverId,
        actualCover: game.cover?.image_id,
      });
    }
  }


  // METHOD 2: Search original and normalized titles.

  const searchTerms = [
    ...new Set([
      ...titles,
      ...titles.map(normalize),
    ]),
  ];

  const candidates = new Map<number, IgdbRating>();

  for (const searchTerm of searchTerms) {
    if (!searchTerm.trim()) continue;

    const games = await igdbRequest<IgdbRating>(
      "games",
      `search "${escapeQuery(searchTerm)}";
       fields ${FIELDS};
       limit 50;`,
    );

    for (const game of games) {
      candidates.set(game.id, game);
    }

    await new Promise((resolve) =>
      setTimeout(resolve, 300),
    );
  }

  const matches = [...candidates.values()].filter(
    (game) =>
      titleMatches(
        game,
        options.manualOverride ? [title] : titles,
      ) &&
      yearMatches(game, expectedYear),
  );

  if (matches.length === 1) {
    return matched(
      title,
      matches[0],
      "MATCHED BY TITLE",
    );
  }

  // METHOD 3: Resolve multiple matches using cover art.

  if (matches.length > 1 && coverId) {
    const coverMatches = matches.filter(
      (game) => game.cover?.image_id === coverId,
    );

    if (coverMatches.length === 1) {
      return matched(
        title,
        coverMatches[0],
        "MATCHED BY TITLE AND COVER",
      );
    }
  }

  // METHOD 4: Resolve multiple matches using exact year.

  if (matches.length > 1 && expectedYear != null) {
    const exactYearMatches = matches.filter(
      (game) => getIgdbYear(game) === expectedYear,
    );

    if (exactYearMatches.length === 1) {
      return matched(
        title,
        exactYearMatches[0],
        "MATCHED BY TITLE AND YEAR",
      );
    }
  }

  if (matches.length > 1) {
    console.log(
      `[AMBIGUOUS MATCH] ${title}: ${matches
        .map(
          (game) =>
            `${game.name} (#${game.id}, ${getIgdbYear(game) ?? "unknown year"})`,
        )
        .join(", ")}`,
    );
  } else {
    console.log(`[NOT FOUND] ${title}`);
  }

  return null;
}

export const IGDB_REFRESH_MS =
  30 * 24 * 60 * 60 * 1000;
