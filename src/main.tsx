import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { messageOf } from "./app/ErrorBoundary";
import { openDb } from "./db/db";
import "./styles.css";

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);

openDb().then(
  (db) =>
    root.render(
      <React.StrictMode>
        <App db={db} />
      </React.StrictMode>,
    ),
  (error: unknown) => root.render(<p className="p-9 text-danger">Helpmi could not open its database: {messageOf(error)}</p>),
);
