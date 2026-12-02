# Our Netrokona

| Folder | What | Stack |
|---|---|---|
| [`frontend/`](frontend/) | Public site and `/admin` UI | React + TypeScript + Vite |
| [`backend/`](backend/) | CMS API (content, submissions, comments, staff accounts) | ASP.NET Core 8 + MySQL |
| [`scraper/`](scraper/) | Data scrapers that write JSON into `frontend/src/data/` | Python + Node |

## Run locally

Start each app in its own terminal.

**Backend** (http://localhost:5080, Swagger at https://localhost:7131/swagger)

```powershell
cd backend/src/NetrokonaCms.Api
dotnet run -- migrate        # first time, and after new migrations
dotnet run                   # or F5 in Visual Studio
```

**Frontend** (http://localhost:5173)

```powershell
cd frontend
npm install                  # first time
npm run dev
```

In development, Vite forwards `/api` and `/media` to the backend at `http://localhost:5080`.
To point it elsewhere, set `API_PROXY`, for example `$env:API_PROXY="https://localhost:7131"`.

More detail: [backend/README.md](backend/README.md), [scraper/README.md](scraper/README.md).
