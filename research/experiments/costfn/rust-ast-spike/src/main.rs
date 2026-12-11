//! Offline benchmark for AST rewrites of already-compiled fixture SQL.
use dau_rust_tally::tally;
use sqlparser::ast::{visit_relations_mut, Ident, ObjectNamePart, Statement};
use sqlparser::dialect::ClickHouseDialect;
use sqlparser::parser::Parser;
use std::{
    env,
    hint::black_box,
    io::{self, Read},
    ops::ControlFlow,
    time::Instant,
};

fn rewrite(sql: &str) -> String {
    let mut statements = Parser::parse_sql(&ClickHouseDialect {}, sql).expect("valid fixture SQL");
    assert!(matches!(statements.as_slice(), [Statement::Query(_)]));
    let mut rewritten = 0;
    let _: ControlFlow<()> = visit_relations_mut(&mut statements, |relation| {
        if let Some(ObjectNamePart::Identifier(name)) = relation.0.last_mut() {
            if name.value == "documents" {
                *name = Ident::new("engagement_documents");
                rewritten += 1;
            }
        }
        ControlFlow::Continue(())
    });
    assert!(rewritten > 0, "fixture must exercise the AST rewrite");
    statements[0].to_string()
}

fn main() {
    let mut sql = String::new();
    io::stdin().read_to_string(&mut sql).expect("read fixture");
    let mut args = env::args().skip(1);
    let rewrite = match args.next().as_deref() {
        Some("uniform") => rewrite,
        Some("tally") => tally::rewrite,
        _ => panic!("select uniform or tally"),
    };
    let Some(rounds) = args.next() else {
        println!("{}", rewrite(&sql));
        return;
    };
    let rounds: usize = rounds.parse().expect("rounds");
    assert!(rounds > 0);
    for _ in 0..10 {
        black_box(rewrite(&sql));
    }
    let start = Instant::now();
    for _ in 0..rounds {
        black_box(rewrite(black_box(&sql)));
    }
    println!("{}", start.elapsed().as_nanos());
}
