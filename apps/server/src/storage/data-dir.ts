import { Context, Layer } from "effect"

// Where the CLIs run: empty directories per chat, inside the data folder.
export class DataDir extends Context.Service<DataDir, string>()("DataDir") {
  static layer = (dir: string) => Layer.succeed(DataDir, dir)
}
// The database file (exporting the workspace copies it).
export class DbPath extends Context.Service<DbPath, string>()("DbPath") {
  static layer = (path: string) => Layer.succeed(DbPath, path)
}
