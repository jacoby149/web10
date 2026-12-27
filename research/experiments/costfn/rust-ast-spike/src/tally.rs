//! Narrow, offline port of the main tally rewrite for the captured fixture.
use sqlparser::ast::{
    visit_expressions_mut, Expr, ObjectNamePart, OrderByKind, Query, Select, SetExpr, Statement,
    TableFactor, VisitMut, VisitorMut, WindowType,
};
use sqlparser::{dialect::ClickHouseDialect, parser::Parser};
use std::{collections::BTreeSet, fmt::Write, ops::ControlFlow};

pub const POSTS: &[(&str, &str, &str)] =
    &[("alice", "post-a", "allowed"), ("bob", "post-b", "allowed")];
pub const PROFILES: &[(&str, &str)] = &[("alice", "profile-a"), ("bob", "profile-b")];
pub const SCOPES: [&str; 3] = [
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
    "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
];

fn parse(sql: &str) -> Query {
    let mut values = Parser::parse_sql(&ClickHouseDialect {}, sql).expect("fixture SQL");
    assert_eq!(values.len(), 1);
    let Statement::Query(query) = values.pop().unwrap() else {
        panic!("expected a single query")
    };
    *query
}

fn select(query: &mut Query) -> &mut Select {
    let SetExpr::Select(value) = &mut *query.body else {
        panic!("expected SELECT")
    };
    value
}

fn q(value: &str) -> String {
    let mut result = String::from("unhex('");
    for byte in value.as_bytes() {
        write!(result, "{byte:02x}").unwrap();
    }
    result.push_str("')");
    result
}

fn joined(values: impl IntoIterator<Item = String>) -> String {
    values.into_iter().collect::<Vec<_>>().join(",")
}

fn relation_name(relation: &TableFactor) -> Option<&str> {
    if let TableFactor::Table { name, .. } = relation {
        if let [ObjectNamePart::Identifier(name)] = name.0.as_slice() {
            return Some(&name.value);
        }
    }
    None
}

struct BoundTables<'a> {
    candidates: &'a str,
    documents: u8,
    attachments: u8,
    windows: u8,
}

impl VisitorMut for BoundTables<'_> {
    type Break = ();

    fn pre_visit_query(&mut self, query: &mut Query) -> ControlFlow<()> {
        let SetExpr::Select(owner) = &mut *query.body else {
            return ControlFlow::Continue(());
        };
        if owner.from.len() != 1 || relation_name(&owner.from[0].relation) != Some("doc_groups") {
            return ControlFlow::Continue(());
        }
        visit_expressions_mut(&mut owner.projection, |expr| {
            if let Expr::Function(func) = expr {
                if let Some(WindowType::WindowSpec(spec)) = &mut func.over {
                    let keys = spec
                        .partition_by
                        .iter()
                        .map(ToString::to_string)
                        .collect::<BTreeSet<_>>();
                    if keys == BTreeSet::from(["doc_id".into(), "group_id".into()]) {
                        let OrderByKind::Expressions(order) =
                            parse("SELECT 1 ORDER BY updated_at DESC,deleted DESC")
                                .order_by
                                .unwrap()
                                .kind
                        else {
                            unreachable!()
                        };
                        spec.order_by = order;
                        self.windows += 1;
                    }
                }
            }
            ControlFlow::Continue(())
        })
    }

    fn post_visit_table_factor(&mut self, factor: &mut TableFactor) -> ControlFlow<()> {
        let (name, inner) = match relation_name(factor) {
            Some("documents") => {
                self.documents += 1;
                (
                    "documents",
                    format!(
                        "SELECT * FROM `engagement_documents` WHERE (author_key,doc_id) IN ({})",
                        self.candidates
                    ),
                )
            }
            Some("doc_groups") => {
                self.attachments += 1;
                (
                    "doc_groups",
                    format!(
                        "SELECT * FROM doc_groups WHERE doc_id IN (SELECT doc_id FROM ({}))",
                        self.candidates
                    ),
                )
            }
            _ => return ControlFlow::Continue(()),
        };
        let TableFactor::Table { alias, .. } = factor else {
            unreachable!()
        };
        // Freeze the supported fixture shape instead of broadening this port
        // into an authority or general-purpose SQL rewriting implementation.
        let alias = alias.as_ref().map_or(name, |a| a.name.value.as_str());
        assert!(alias
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_'));
        *factor = select(&mut parse(&format!("SELECT * FROM ({inner}) AS {alias}")))
            .from
            .remove(0)
            .relation;
        ControlFlow::Continue(())
    }
}

fn bounded<'a>(query: &mut Query, pairs: impl IntoIterator<Item = (&'a str, &'a str)>) {
    let keys = joined(
        pairs
            .into_iter()
            .collect::<BTreeSet<_>>()
            .into_iter()
            .map(|(a, d)| format!("({},{})", q(a), q(d))),
    );
    let predicate = if keys.is_empty() {
        "0".to_owned()
    } else {
        format!("(author_key,doc_id) IN ({keys})")
    };
    let candidates =
        format!("SELECT author_key,doc_id FROM `engagement_documents` WHERE {predicate}");
    let mut visitor = BoundTables {
        candidates: &candidates,
        documents: 0,
        attachments: 0,
        windows: 0,
    };
    let _ = query.visit(&mut visitor);
    assert_eq!(
        (visitor.documents, visitor.attachments, visitor.windows),
        (1, 1, 1)
    );
    *query = parse(&format!(
        "SELECT * FROM ({query}) AS authorized_segment WHERE 1"
    ));
}

// Exact aggregate, grouping and predicate shapes for the three frozen joins.
// Any additional predicate or unfamiliar aggregate refuses this offline port.
const COUNTS: &[(&str, &str, &str, &[(&str, &str)])] = &[
    ("eng", "SELECT ref_value, countIf(JSONExtractString(body, 'type') = 'like') AS like_count, countIf(JSONExtractString(body, 'type') = 'dislike') AS dislike_count FROM reactions WHERE ref_value <> '' AND JSONExtractString(body, 'target_id') = '' GROUP BY ref_value", "ref_value", &[("like_count", "reactions:like:direct"), ("dislike_count", "reactions:dislike:direct")]),
    ("rp", "SELECT ref_value AS repost_of, count() AS repost_count FROM posts WHERE ref_value <> '' GROUP BY repost_of", "repost_of", &[("repost_count", "reposts")]),
    ("cmt", "SELECT ref_value AS post_id, count() AS comment_count FROM comments WHERE ref_value <> '' GROUP BY post_id", "post_id", &[("comment_count", "comments")]),
];

pub fn rewrite(sql: &str) -> String {
    rewrite_bound(sql, POSTS, PROFILES, SCOPES)
}

pub fn rewrite_bound(
    sql: &str,
    posts: &[(&str, &str, &str)],
    profiles: &[(&str, &str)],
    scopes: [&str; 3],
) -> String {
    assert!(
        !posts.is_empty(),
        "empty fixture page is outside this tally stage"
    );
    let mut tree = parse(sql);
    let with = tree.with.as_mut().expect("compiled CTEs");
    let names = with
        .cte_tables
        .iter()
        .map(|cte| cte.alias.name.value.as_str())
        .collect::<BTreeSet<_>>();
    assert_eq!(
        names,
        BTreeSet::from(["posts", "profile", "comments", "reactions"])
    );
    with.cte_tables
        .retain(|cte| matches!(cte.alias.name.value.as_str(), "posts" | "profile"));
    for cte in &mut with.cte_tables {
        if cte.alias.name.value == "posts" {
            bounded(&mut cte.query, posts.iter().map(|(a, d, _)| (*a, *d)));
        } else {
            bounded(&mut cte.query, profiles.iter().copied());
        }
    }
    let docs = joined(
        posts
            .iter()
            .map(|(_, d, _)| *d)
            .collect::<BTreeSet<_>>()
            .into_iter()
            .map(q),
    );
    let body = select(&mut tree);
    assert_eq!(body.from.len(), 1);
    assert_eq!(relation_name(&body.from[0].relation), Some("posts"));
    assert_eq!(body.from[0].joins.len(), 4);
    for ((join, (alias, expected, target, counts)), scope) in
        body.from[0].joins.iter_mut().zip(COUNTS).zip(scopes)
    {
        let TableFactor::Derived {
            subquery,
            alias: actual,
            ..
        } = &mut join.relation
        else {
            panic!("expected derived tally input")
        };
        assert_eq!(actual.as_ref().unwrap().name.value, *alias);
        assert_eq!(
            subquery.to_string(),
            parse(expected).to_string(),
            "unexpected tally input"
        );
        let mut names = counts
            .iter()
            .map(|(_, name)| *name)
            .collect::<BTreeSet<_>>();
        if *alias == "eng" {
            names.insert("reactions:present:direct");
        }
        let names = joined(names.into_iter().map(q));
        let scope = q(scope);
        let fields = joined(counts.iter().map(|(alias, name)| {
            format!("maxIf(value, counter_name = {}) AS \"{alias}\"", q(name))
        }));
        **subquery = parse(&format!("SELECT doc_id AS \"{target}\", {fields} FROM counting_numbers_tally WHERE scope_key IN ({scope}) AND doc_id IN ({docs}) AND counter_name IN ({names}) GROUP BY doc_id"));
    }
    let triples = joined(
        posts
            .iter()
            .map(|(a, d, g)| format!("({},{},{})", q(a), q(d), q(g))),
    );
    let original = body.selection.take().expect("compiled feed selection");
    body.selection = select(&mut parse(&format!(
        "SELECT 1 WHERE ({original}) AND (p.author_key,p.doc_id,p.group_id) IN ({triples})"
    )))
    .selection
    .take();
    format!("/* ENGAGEMENT_DOC_COUNTS TALLY */ {tree}")
}
