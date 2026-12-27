//! Offline Python call boundary; never imported by the serving API.
#[cfg(feature = "python")]
mod python {
    use super::tally;
    use pyo3::{exceptions::PyValueError, prelude::*, wrap_pyfunction};

    #[pyfunction]
    fn rewrite_tally(
        py: Python<'_>,
        compiled: String,
        posts: Vec<(String, String, String)>,
        profiles: Vec<(String, String)>,
        scopes: (String, String, String),
    ) -> PyResult<String> {
        if posts.is_empty()
            || posts.len() > 21
            || profiles.len() > 21
            || posts
                .iter()
                .any(|(a, d, g)| a.is_empty() || d.is_empty() || g.is_empty())
            || profiles.iter().any(|(a, d)| a.is_empty() || d.is_empty())
            || [&scopes.0, &scopes.1, &scopes.2]
                .iter()
                .any(|s| s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            return Err(PyValueError::new_err("unsupported offline fixture inputs"));
        }
        Ok(py.allow_threads(move || {
            let picks: Vec<_> = posts
                .iter()
                .map(|(a, d, g)| (a.as_str(), d.as_str(), g.as_str()))
                .collect();
            let profiles: Vec<_> = profiles
                .iter()
                .map(|(a, d)| (a.as_str(), d.as_str()))
                .collect();
            tally::rewrite_bound(
                &compiled,
                &picks,
                &profiles,
                [&scopes.0, &scopes.1, &scopes.2],
            )
        }))
    }

    #[pymodule]
    fn dau_rust_tally(module: &Bound<'_, PyModule>) -> PyResult<()> {
        module.add_function(wrap_pyfunction!(rewrite_tally, module)?)?;
        Ok(())
    }
}

pub mod tally;
