# SchoolMoney

Aplikacja webowa do obsługi zbiórek klasowych — projekt zaliczeniowy z PAW 2026/27.

Rodzice zakładają konta, dodają dzieci i dołączają do klas kodem od Skarbnika. Skarbnik tworzy zbiórki
(stała kwota od dziecka, osobne konto zbiórki), a rodzice płacą z wirtualnego Portfela. System obsługuje
wpłaty częściowe, płacenie za inne dziecko, wycofanie wpłaty, wypłaty Skarbnika z fakturami oraz zamknięcie
zbiórki z automatycznym zwrotem środków. Są też raporty (zbiórka / dziecko / klasa, CSV i PDF), czat oraz
panel administratora z blokowaniem kont i zbiórek.

- Projekt w Figma: [SchoolMoney — projekt aplikacji webowej](https://www.figma.com/design/C8tj7so2uCm9naKw2D1ceA/SchoolMoney-%E2%80%94-projekt-aplikacji-webowej)

## Stack

| Warstwa | Technologie |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, react-hook-form |
| Wspólne | `shared/` — schematy walidacji **zod** i typy DTO używane przez frontend i backend |
| Backend | Python 3.12, Django 5.2, Django REST Framework, JWT (PyJWT), bcrypt, gunicorn |
| Baza danych | PostgreSQL 16 |
| Testy | Vitest, Testing Library, MSW (mock API) · pytest + pytest-django (backend) |
| Uruchomienie | Docker Compose (db + server + client/nginx) |

## Struktura

```
shared/   wspólne schematy walidacji, typy API, obsługa kwot i numerów IBAN
client/   frontend (wszystkie ekrany z Figmy) + mock API (MSW) + testy
server/   backend Django REST Framework (modele i migracje w server/api, dane demo: manage.py seed)
docs/     specyfikacja API, reguły biznesowe, lista zadań backendu
```

## Uruchomienie

Wymagania: Node.js 22+, npm 10+, Python 3.12, Docker.

```bash
npm install

# Frontend z wbudowanym mock API (nie wymaga backendu ani bazy)
npm run dev:client             # http://localhost:5173

# Backend + baza lokalnie
docker compose up db -d        # PostgreSQL na localhost:5433
cd server
python -m venv .venv && .venv\Scripts\activate   # Linux/macOS: source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
python manage.py migrate && python manage.py seed
cd .. && npm run dev:server    # http://localhost:3000/api/health

# Całość w Dockerze
docker compose up --build      # http://localhost:8080
VITE_USE_MOCKS=true docker compose up --build   # frontend w Dockerze na mock API
```

Aby frontend w trybie dev korzystał z prawdziwego backendu, utwórz `client/.env.local` z `VITE_USE_MOCKS=false`.

## Testy

```bash
npm test             # testy shared (walidacja, kwoty, IBAN) + testy UI (formularze, nawigacja, płatności…)
npm run typecheck    # TypeScript we wszystkich pakietach
cd server && python -m pytest      # testy backendu (osobna, tymczasowa baza testowa)
python server/scripts/smoke_e2e.py # test całości przez nginx (na świeżej bazie, patrz opis w pliku)
```

## Konta demo

Hasło dla wszystkich: `password123`

| E-mail | Rola |
|---|---|
| marta.nowak@example.com | rodzic, Skarbnik klasy 3B |
| ewa.k@example.com | rodzic w klasie 3B |
| admin@schoolmoney.pl | administrator |

## Dokumentacja

- [docs/API.md](docs/API.md) — kontrakt REST API
- [docs/BUSINESS_RULES.md](docs/BUSINESS_RULES.md) — reguły biznesowe (księga transakcji, płatności, zwroty)
- [docs/BACKEND_TASKS.md](docs/BACKEND_TASKS.md) — status i mapa backendu
- [server/CLAUDE.md](server/CLAUDE.md) — budowa backendu, komendy, zmienne środowiskowe
- [CLAUDE.md](CLAUDE.md) — opis projektu dla asystenta AI (Claude Code)

## Gałęzie

- `main` — wersja końcowa
- `dev` — bieżąca praca
