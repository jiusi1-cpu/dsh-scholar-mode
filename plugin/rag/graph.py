"""Read-only projection of the stored LightRAG facts and their source documents."""

from collections import Counter
from hashlib import sha256

from lightrag.constants import GRAPH_FIELD_SEP, RELATION_NO_EVIDENCE_SOURCE_IDS

DOCUMENT_CATEGORY = "原始文档"
OTHER_CATEGORY = "其他关联"
MAX_DOCUMENTS = 140
MAX_ENTITIES = 300
MAX_LINKS = 920

ENTITY_CATEGORIES = {
    name: category
    for category, types in (
        ("核心概念", ("concept", "method", "technology", "data", "theory", "idea", "理论", "概念", "方法", "技术", "数据")),
        ("机构与政策", ("organization", "institution", "policy", "law", "regulation", "组织", "机构", "政策", "法规")),
        ("案例与地点", ("location", "place", "event", "case", "project", "地点", "案例", "事件", "项目")),
        ("人物与观点", ("person", "perspective", "opinion", "viewpoint", "人物", "观点")),
    )
    for name in types
}


def document_metadata(row: dict) -> dict:
    return {**{key: row.get(key) for key in ("id", "name", "indexedAt", "mtime")},
            **{key: row[key] for key in ("demo", "cluster", "documentDate") if key in row}}


def bounded_text(value, limit: int) -> str:
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def provenance(record: dict, chunks: dict[str, str], names: dict[str, str]) -> tuple[list[str], bool]:
    declared_chunks = set(str(record.get("source_id", "")).split(GRAPH_FIELD_SEP))
    declared_chunks -= RELATION_NO_EVIDENCE_SOURCE_IDS | {""}
    declared_names = set(str(record.get("file_path", "")).split(GRAPH_FIELD_SEP)) - {"", "UNKNOWN"}
    if declared_chunks:
        supported = sorted({chunks[key] for key in declared_chunks if key in chunks})
        complete = declared_chunks <= chunks.keys() and declared_names <= names.keys()
    else:
        supported = sorted({names[name] for name in declared_names if name in names})
        complete = declared_names <= names.keys()
    # A merged description can contain evidence from any of its constituent files.
    return supported, complete


def focus_scope(graph: dict, focus: dict, compare_dates: bool = False) -> tuple[dict, frozenset[str]] | None:
    """Resolve the selected topic against server-owned provenance."""
    documents = {row["id"]: row for row in graph["documents"]}
    if cluster := focus.get("cluster"):
        members = [row for row in graph["nodes"] if row.get("cluster") == cluster]
        if not members:
            return None
        grouped = {key for key, row in documents.items() if row.get("cluster") == cluster}
        grouped.update(key for row in members for key in row["documentIds"]
                       if key in documents and documents[key].get("cluster") in (None, "", cluster))
        return {"cluster": cluster, "name": cluster}, frozenset(grouped)

    key = focus.get("id")
    if key in documents:
        document = documents[key]
        grouped = {key}
        if compare_dates:
            if cluster := document.get("cluster"):
                grouped.update(item for item, row in documents.items() if row.get("cluster") == cluster)
            for node in graph["nodes"]:
                if key in node["documentIds"]:
                    grouped.update(node["documentIds"])
        return {"id": key, "name": document["name"]}, frozenset(grouped & documents.keys())
    node = next((row for row in graph["nodes"] if row["id"] == key), None)
    if not node:
        return None
    grouped = set(node["documentIds"])
    for edge in graph["links"]:
        if key == edge["source"] or key == edge["target"]:
            grouped.update(edge["documentIds"])
    return {"id": key, "name": node["name"]}, frozenset(grouped & documents.keys())


def project_graph(state: str, error: str | None, rows: dict[str, dict],
                  stored_nodes: list[dict], stored_edges: list[dict], chunks: dict[str, str]) -> dict:
    names = {name: row["id"] for name, row in rows.items()}
    documents = sorted(
        map(document_metadata, rows.values()),
        key=lambda row: (row["indexedAt"] or row["mtime"] or "", row["id"]),
        reverse=True,
    )
    visible_docs = documents[:MAX_DOCUMENTS]
    visible_doc_ids = {row["id"] for row in visible_docs}
    entities = {}
    provenance_links = 0
    for record in stored_nodes:
        label = record.get("id")
        source_ids, complete = provenance(record, chunks, names)
        if not isinstance(label, str) or not label.strip() or not source_ids:
            continue
        provenance_links += len(source_ids)
        entities[label] = {
            "id": "ent-" + sha256(label.encode("utf-8")).hexdigest(),
            "name": bounded_text(label, 190),
            "category": ENTITY_CATEGORIES.get(str(record.get("entity_type", "")).strip().casefold(), OTHER_CATEGORY),
            "description": bounded_text(record.get("description"), 520) if complete else "",
            "documentIds": [key for key in source_ids if key in visible_doc_ids],
        }

    relations = []
    degrees = Counter()
    for record in stored_edges:
        source, target = record.get("source"), record.get("target")
        if source not in entities or target not in entities:
            continue
        source_ids, complete = provenance(record, chunks, names)
        if not source_ids:
            continue
        source, target = sorted((entities[source]["id"], entities[target]["id"]))
        degrees.update((source, target))
        relations.append({
            "source": source, "target": target,
            "description": bounded_text(record.get("description"), 360) if complete else "",
            "documentIds": [key for key in source_ids if key in visible_doc_ids],
        })

    visible_entities = sorted(
        (entity for entity in entities.values() if entity["documentIds"]),
        key=lambda entity: (-degrees[entity["id"]], -len(entity["documentIds"]), entity["name"], entity["id"]),
    )[:MAX_ENTITIES]
    entity_ids = {entity["id"] for entity in visible_entities}
    document_nodes = [{
        "id": row["id"], "name": row["name"], "category": DOCUMENT_CATEGORY,
        "description": "", "documentIds": [row["id"]],
    } for row in visible_docs]
    links = sorted(
        (link for link in relations if link["source"] in entity_ids and link["target"] in entity_ids
         and link["documentIds"]),
        key=lambda link: (-degrees[link["source"]] - degrees[link["target"]], link["source"], link["target"]),
    )
    # Each displayed entity keeps a connection to its original document.
    sources = [{"source": entity["id"], "target": entity["documentIds"][0],
                "description": "来源文档", "documentIds": entity["documentIds"][:1]} for entity in visible_entities]
    more_sources = [
        {"source": entity["id"], "target": key, "description": "来源文档", "documentIds": [key]}
        for entity in visible_entities for key in entity["documentIds"][1:]
    ]
    links = (sources + links + more_sources)[:MAX_LINKS]
    counts = Counter(key for link in links for key in (link["source"], link["target"]))
    nodes = document_nodes + visible_entities
    totals = {
        "documents": len(documents),
        "nodes": len(documents) + len(entities),
        "links": len(relations) + provenance_links,
        "entities": len(entities),
        "relations": len(relations),
    }
    return {
        "state": state, "error": error, "documents": visible_docs,
        "nodes": [{**node, "degree": counts[node["id"]]} for node in nodes],
        "links": links, "totals": totals,
        "truncated": len(nodes) < totals["nodes"] or len(links) < totals["links"],
    }
