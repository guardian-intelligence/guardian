"""Check the read-only Python stack at startup and through f4."""
import os

# Use the same small workload in both pools, including during pod startup.
os.environ["OMP_NUM_THREADS"] = os.environ["OPENBLAS_NUM_THREADS"] = "1"

import duckdb
import networkx as nx
import numpy as np
import pandas as pd
import scipy.linalg
import sklearn
from sklearn.linear_model import LinearRegression
import sympy as sp


def main():
    a = np.array([[2., 1.], [1., 2.]])
    b = np.array([4., 5.])
    np.testing.assert_allclose(np.linalg.solve(a, b), [1., 2.])
    np.testing.assert_allclose(scipy.linalg.solve(a, b), [1., 2.])
    fit = LinearRegression(fit_intercept=False).fit(a, b)
    np.testing.assert_allclose(fit.coef_, [1., 2.])
    assert pd.Series(b).sum() == 9
    assert sp.isprime(101)
    assert nx.shortest_path_length(nx.path_graph(4), 0, 3) == 3
    with duckdb.connect(config={"threads": 1}) as db:
        assert db.execute("SELECT sum(i) FROM range(5) AS t(i)").fetchone() == (10,)
    for package in (np, scipy, pd, sp, nx, sklearn, duckdb):
        print(package.__name__, package.__version__)


if __name__ == "__main__":
    main()
