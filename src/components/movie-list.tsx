// Movies as a list, each with its poster, title and the AI curator's note
import type { Poster } from "@/components/posters"
import { Badge } from "@/components/ui/badge"

export interface ListItem extends Poster {
  note: string | null
}

export function MovieList({
  movies,
  label,
}: {
  movies: ListItem[]
  label: string
}) {
  return (
    <ol className="flex flex-col gap-8" aria-label={label}>
      {movies.map((movie) => (
        <li key={movie.id} className="flex gap-4 sm:gap-6">
          <div className="relative aspect-2/3 w-20 shrink-0 self-start overflow-hidden rounded-sm bg-muted sm:w-24">
            {movie.poster_url && (
              <img
                src={movie.poster_url}
                alt=""
                width="500"
                height="750"
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            )}
          </div>
          <div className="flex flex-col items-start gap-1">
            {movie.badge && (
              <Badge className="mb-1 font-bold tabular-nums">
                {movie.badge}
              </Badge>
            )}
            <h2 className="text-lg leading-snug font-semibold">
              <a
                href={movie.href}
                className="underline-offset-4 hover:underline"
              >
                {movie.title}
              </a>
            </h2>
            <p className="text-sm text-muted-foreground">{movie.genres}</p>
            {movie.note && <p className="mt-1 text-pretty">{movie.note}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}
