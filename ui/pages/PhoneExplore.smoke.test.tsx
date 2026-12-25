import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { RemoteContext, type Remote } from "../remote/RemoteContext";
import { Search } from "./Search";

function render(url: string, seed: (qc: QueryClient) => void = () => {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  seed(qc);
  return renderToString(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <RemoteContext.Provider value={{} as Remote}>
          <Search />
        </RemoteContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

test("phone Explore browses: title, chips, hero, genres", () => {
  const html = render("/remote/search", (qc) =>
    qc.setQueryData(["trending", "hero"], [{ id: 1, mediaType: "tv", title: "Silent Night", year: "2026", posterPath: null, backdropPath: "/b.jpg", genres: ["Crime"] }]),
  );
  expect(html).toContain("Explore");
  expect(html).toContain("Silent Night");
  expect(html).toContain("Browse by genre");
  expect(html).toContain("Documentary");
});

test("phone Explore results: counted chips, a person on top, list marks on rows", () => {
  const html = render("/remote/search?q=nolan", (qc) => {
    qc.setQueryData(["search", "nolan"], {
      results: [
        { id: 1, mediaType: "movie", title: "Oppenheimer", year: "2023", posterPath: null },
        { id: 2, mediaType: "tv", title: "Westworld", year: "2016", posterPath: null },
      ],
      people: [{ id: 3, name: "Christopher Nolan", profilePath: null, department: "Directing", knownFor: ["Inception"] }],
      top: "person",
    });
    qc.setQueryData(["collection", "marks"], { "movie-1": "watched" });
  });
  expect(html).toContain("Films, 1 result");
  expect(html).toContain("People, 1 result");
  expect(html).toContain("Top result");
  expect(html).toContain("Director");
  expect(html).toContain("In Watched");
  expect(html).toContain("Add Westworld to To watch");
  expect(html).toContain("2016 · Series");
});

test("phone Explore genre view", () => {
  const html = render("/remote/search?genre=crime");
  expect(html).toContain("Crime");
  expect(html).toContain("Back to Explore");
});
