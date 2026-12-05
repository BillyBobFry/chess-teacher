# Real games

Games really played online, exported as each site exports them, so the PGN reader is tested on
what players paste, not only on games written for the tests. Each file is one game, copied
whole from the site's export (headers, clocks and all).

| File                       | Source                                                  | What it shows                                                               |
| :------------------------- | :------------------------------------------------------ | :-------------------------------------------------------------------------- |
| `lichess-normal.pgn`       | Lichess, https://lichess.org/6p6wZYne                   | Clock comments, `Opening` and `ECO` headers; ends in checkmate ("Normal")   |
| `lichess-time-forfeit.pgn` | Lichess, https://lichess.org/sGH3YdaD                   | A game lost on time ("Time forfeit")                                        |
| `lichess-abandoned.pgn`    | Lichess, https://lichess.org/1nTJmWls                   | A game abandoned before a move was played: it has none, so it can't be read |
| `lichess-draw.pgn`         | Lichess, https://lichess.org/5RVGIUw9                   | A draw agreed, not over on the board                                        |
| `chesscom-resignation.pgn` | Chess.com, https://www.chess.com/game/live/188630639968 | "won by resignation", with Chess.com's `Link`, `StartTime` and `EndTime`    |
| `chesscom-on-time.pgn`     | Chess.com, https://www.chess.com/game/live/188477594692 | "won on time"                                                               |

Lichess publishes its games under CC0 (https://database.lichess.org). The Chess.com games are
public games, as its public API serves them (https://www.chess.com/news/view/published-data-api).
Like the recorded data in `tools/sim`, these files are never edited to make a test pass.
