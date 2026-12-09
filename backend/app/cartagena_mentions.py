from __future__ import annotations

import re
import unicodedata
from bisect import bisect_left
from dataclasses import dataclass
from typing import TypedDict


class MentionSpan(TypedDict):
    segment_id: int
    start: int
    end: int


class Mention(TypedDict):
    client_id: str
    time: float
    spans: list[MentionSpan]


@dataclass(frozen=True)
class _Word:
    segment: int
    start: int
    end: int


_WORD = re.compile(r"[^\W_]+")
_SENTENCE_END = re.compile(r"[.!?;]")
_LOOKALIKES = str.maketrans("аеон", "aeon")
_CITY = r"cartag(?:ena|en|ana|ina|ene|ona|eno)"
_MAYOR = r"alcald(?:ia|e|esa)|alcalte|alalde"
_GOVERNMENT = r"(?:administracion(?:es)?|gobierno|ejecutivo) (?:distrital|municipal|local)"
_FIRST_NAME = r"dum(?:ek|ecq?|eque)"
_NAME = rf"{_FIRST_NAME} turbay(?: paz)?"
_DIRECT = re.compile(
    rf"\b(?:"
    rf"(?:(?:la|el) )?(?:{_MAYOR})(?: mayor| distrital| municipal)?"
    rf"(?: de| del distrito de| en)?(?: la ciudad de)? {_CITY}"
    rf"|(?:{_MAYOR})(?: mayor)? turbay(?: paz)?"
    rf"|{_GOVERNMENT}(?: de| en)?(?: la ciudad de)? {_CITY}"
    rf"|administracion(?:es)? (?:tanto )?municipal (?:de|en) envig\w* como distrital"
    rf" (?:de|en)(?: la ciudad de)? {_CITY}"
    rf"|administracion(?:es)? municipal y distrital de envig\w* y de {_CITY}"
    rf"|{_NAME}"
    rf")\b"
)
_CITY_WORD = re.compile(rf"\b{_CITY}\b")
_CONTEXTUAL = re.compile(
    rf"\b(?P<official>(?:el |la |del )?(?:senor |senora )?(?:{_MAYOR})"
    rf"(?: mayor)?(?: de la ciudad)?|(?:el|los) alcaldes? locales?)\b"
    rf"|\b(?P<name>(?:(?:don|senor) )?{_FIRST_NAME}|turbay paz)\b"
    rf"|\b(?P<implicit>el de {_CITY}|(?:el|al) mandatario central|el ejecutivo)\b"
    rf"|\b(?P<office>departamento administrativo de transito y transporte|datt"
    rf"|secretari[oa] de planeacion)\b"
    rf"|\b(?P<administration>la administracion|sus gobernantes)\b"
)
_OTHER_OFFICE = re.compile(
    r"^ (?:de|del) (?:la ciudad de |el municipio de )?([\w]+|\|)"
)
_LOCAL_CONTEXT = re.compile(r"\b(?:localidad(?:es)?|pot|planeacion|concejo|consejo distrital)\b")
_CITY_HALL = "alcaldia-de-cartagena"
CLIENTS = {
    "aguas-de-cartagena": "Aguas de Cartagena",
    "turismo": "Turismo",
    _CITY_HALL: "Alcaldía de Cartagena",
    "ipcc": "IPCC",
    "corpoturismo": "Corpoturismo",
    "gobernacion-de-bolivar": "Gobernación de Bolívar",
}
DEFAULT_CLIENT_IDS = (_CITY_HALL,)
_CLIENT_PATTERNS = {
    "aguas-de-cartagena": re.compile(rf"\b(?:aguas de {_CITY}|acua ?car)\b"),
    "turismo": re.compile(
        r"\b(?<!corpo )(?<!corporacion )(?<!corporacion de )(?:turismo|turistas?|turistic[oa]s?)\b"
    ),
    "ipcc": re.compile(
        rf"\b(?:ipcc|i (?:\| )?p (?:\| )?c (?:\| )?c"
        rf"|instituto de patrimonio y cultura de {_CITY}(?: de indias)?)\b"
    ),
    "corpoturismo": re.compile(
        rf"\b(?:corpo ?turismo|corporacion (?:de )?turismo (?:de )?{_CITY}(?: de indias)?)\b"
    ),
    "gobernacion-de-bolivar": re.compile(
        r"\b(?:gobernacion|gobernador(?:a)?|gobierno departamental)(?: del departamento)? de bolivar\b"
    ),
}


def _normalized(word: str) -> str:
    letters = unicodedata.normalize("NFKD", word.casefold())
    return "".join(letter for letter in letters if not unicodedata.combining(letter)).translate(_LOOKALIKES)


def _searchable_text(segments: list[dict]) -> tuple[str, list[int], list[_Word]]:
    starts = []
    words = []
    fragments = []
    length = 0
    previous_end = None
    for index, segment in enumerate(segments):
        if previous_end is not None and segment["start"] - previous_end > 2.5:
            fragments.append(" |")
            length += 2
        previous_end = segment["end"]
        text = segment["text"]
        cursor = 0
        for match in _WORD.finditer(text):
            if _SENTENCE_END.search(text, cursor, match.start()):
                fragments.append(" |")
                length += 2
            word = _normalized(match[0])
            fragments.append(" " + word)
            starts.append(length + 1)
            words.append(_Word(index, match.start(), match.end()))
            length += len(word) + 1
            cursor = match.end()
        if _SENTENCE_END.search(text, cursor):
            fragments.append(" |")
            length += 2
    return "".join(fragments), starts, words


def _near(times: list[float], time: float, seconds: float) -> bool:
    index = bisect_left(times, time - seconds)
    return index < len(times) and times[index] <= time + seconds


def _span(segment: dict, start: int, end: int) -> MentionSpan:
    # JavaScript indexes string slices in UTF-16 code units.
    text = segment["text"]
    return {
        "segment_id": segment["id"],
        "start": len(text[:start].encode("utf-16-le")) // 2,
        "end": len(text[:end].encode("utf-16-le")) // 2,
    }


def _city_hall_matches(text: str, starts: list[int], words: list[_Word], segments: list[dict]) -> list[re.Match[str]]:
    def time_at(offset: int) -> float:
        return float(segments[words[bisect_left(starts, offset)].segment]["start"])

    direct = list(_DIRECT.finditer(text))
    direct_times = sorted(time_at(match.start()) for match in direct)
    city_times = sorted(time_at(match.start()) for match in _CITY_WORD.finditer(text))
    matches = list(direct)

    for match in _CONTEXTUAL.finditer(text):
        time = time_at(match.start())
        if match.lastgroup == "official":
            qualifier = _OTHER_OFFICE.match(text[match.end():match.end() + 55])
            if qualifier and not _CITY_WORD.fullmatch(qualifier[1]):
                continue
            if _near(direct_times, time, 80) or (
                any(word in match[0] for word in ("alcaldia", "de la ciudad", "local"))
                and _near(city_times, time, 40)
            ):
                matches.append(match)
        elif match.lastgroup == "name":
            if _near(city_times, time, 40) or _near(direct_times, time, 80):
                matches.append(match)
        elif match.lastgroup == "office":
            if _near(city_times, time, 40) or _near(direct_times, time, 45):
                matches.append(match)
        elif match.lastgroup == "administration":
            if _near(city_times, time, 35):
                matches.append(match)
        elif _near(direct_times, time, 80) or (
            match.lastgroup == "implicit"
            and _near(city_times, time, 150)
            and _LOCAL_CONTEXT.search(text[max(0, match.start() - 300):match.end() + 300])
        ):
            matches.append(match)

    return matches


def _build_mentions(
    client_id: str,
    matches: list[re.Match[str]],
    text: str,
    starts: list[int],
    words: list[_Word],
    segments: list[dict],
) -> list[Mention]:
    ranges: list[tuple[int, int]] = []
    for match in sorted(matches, key=lambda item: (item.start(), item.end())):
        first = bisect_left(starts, match.start())
        limit = bisect_left(starts, match.end())
        if ranges and first < ranges[-1][1]:
            ranges[-1] = (ranges[-1][0], max(ranges[-1][1], limit))
        elif client_id == _CITY_HALL and ranges and first - ranges[-1][1] <= 2:
            previous_end = ranges[-1][1]
            bridge = text[starts[previous_end - 1]:starts[first]].split()[1:]
            if all(word in {"el", "la", "senor", "senora", "don"} for word in bridge):
                ranges[-1] = (ranges[-1][0], limit)
            else:
                ranges.append((first, limit))
        else:
            ranges.append((first, limit))

    mentions = []
    for first, limit in ranges:
        selected = words[first:limit]
        spans = []
        start_word = selected[0]
        last_word = start_word
        for word in selected[1:]:
            if word.segment != last_word.segment:
                spans.append(_span(segments[last_word.segment], start_word.start, last_word.end))
                start_word = word
            last_word = word
        spans.append(_span(segments[last_word.segment], start_word.start, last_word.end))
        mentions.append({
            "client_id": client_id,
            "time": float(segments[selected[0].segment]["start"]),
            "spans": spans,
        })
    return mentions


def find_client_mentions(segments: list[dict], client_ids: list[str]) -> list[Mention]:
    if not segments or not client_ids:
        return []
    text, starts, words = _searchable_text(segments)
    mentions = []
    for client_id in client_ids:
        if client_id == _CITY_HALL:
            matches = _city_hall_matches(text, starts, words, segments)
        else:
            matches = list(_CLIENT_PATTERNS[client_id].finditer(text))
        mentions.extend(_build_mentions(client_id, matches, text, starts, words, segments))
    return sorted(mentions, key=lambda mention: (mention["time"], mention["spans"][0]["start"]))
