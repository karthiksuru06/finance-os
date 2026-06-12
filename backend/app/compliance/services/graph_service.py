"""Knowledge graph derived at query time from existing tables.

No graph database, no sync pipeline: clients, notices, authorities,
documents and assignees ARE a graph already — this service just projects
the relational rows into {nodes, edges} for visualization and navigation.
Tenancy follows CRIT-1: explicit client filter on notices (defense in
depth on top of RLS), owner-or-shared predicate on documents.
"""
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.compliance.models.client import Client
from app.compliance.models.notice import ComplianceNotice
from app.models.document import Document
from app.models.document_permission import DocumentPermission
from app.models.user import User


def build_graph(
    db: Session,
    *,
    user_id: int,
    client_id: int | None,
    max_notices: int = 200,
) -> dict:
    stmt = (
        select(ComplianceNotice)
        .order_by(ComplianceNotice.created_at.desc())
        .limit(max(10, min(500, max_notices)))
    )
    if client_id is not None:
        stmt = stmt.where(ComplianceNotice.client_id == client_id)
    notices = db.execute(stmt).scalars().all()

    nodes: dict[str, dict] = {}
    edges: list[dict] = []

    def add_node(key: str, type_: str, label: str, **meta) -> None:
        if key not in nodes:
            nodes[key] = {"id": key, "type": type_, "label": label, "meta": meta}

    def add_edge(source: str, target: str, type_: str) -> None:
        edges.append({"source": source, "target": target, "type": type_})

    client_ids = {n.client_id for n in notices if n.client_id is not None}
    if client_ids:
        for c in db.execute(select(Client).where(Client.id.in_(client_ids))).scalars():
            add_node(f"client:{c.id}", "client", c.name)

    assigned_ids = {n.assigned_user_id for n in notices if n.assigned_user_id}
    users_by_id: dict[int, User] = {}
    if assigned_ids:
        for u in db.execute(select(User).where(User.id.in_(assigned_ids))).scalars():
            users_by_id[u.id] = u
            add_node(f"user:{u.id}", "user", u.full_name or u.username)

    for n in notices:
        nkey = f"notice:{n.id}"
        add_node(
            nkey,
            "notice",
            n.notice_number,
            status=n.status,
            risk_tier=n.risk_tier,
            deadline=str(n.response_deadline) if n.response_deadline else None,
        )
        akey = f"authority:{n.authority}"
        add_node(akey, "authority", n.authority)
        add_edge(nkey, akey, "issued_by")
        if n.client_id is not None and f"client:{n.client_id}" in nodes:
            add_edge(nkey, f"client:{n.client_id}", "belongs_to")
        if n.assigned_user_id and n.assigned_user_id in users_by_id:
            add_edge(nkey, f"user:{n.assigned_user_id}", "assigned_to")

    notice_ids = [n.id for n in notices]
    if notice_ids:
        # Same owner-or-shared predicate as unified search's documents leg —
        # documents are NOT tenant rows (CRIT-1).
        doc_stmt = select(Document).where(
            Document.notice_id.in_(notice_ids),
            or_(
                Document.user_id == user_id,
                Document.id.in_(
                    select(DocumentPermission.document_id).where(
                        DocumentPermission.user_id == user_id
                    )
                ),
            ),
        )
        for d in db.execute(doc_stmt).scalars():
            dkey = f"document:{d.id}"
            category = getattr(d.category, "value", d.category)
            add_node(dkey, "document", d.original_filename, category=str(category))
            add_edge(dkey, f"notice:{d.notice_id}", "attached_to")

    return {
        "nodes": list(nodes.values()),
        "edges": edges,
        "counts": {
            "notices": len(notice_ids),
            "nodes": len(nodes),
            "edges": len(edges),
        },
    }
