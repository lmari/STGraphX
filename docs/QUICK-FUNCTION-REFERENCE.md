# STGraphX - Quick Function Reference

Generated automatically from `i18n-inline.js` and `graph-functions.js` (release 2026.12.24).

Regenerate with `npm run docs:functions`.

List of functions, system variables, and utilities available in expressions.

## Special notation

### `_`

**Signature:** `_`

Pipeline placeholder for `|>`. In the right-hand expression it represents the value, evaluated once, from the left-hand expression. `|>` has the lowest precedence and is left-associative.

*Examples*
- `x |> _ + 1 |> _ * 2`
- `[1,2,3] |> _[0]`
- `sin(time) |> if(_ > 0, 2*_, -_)`

---

### `|>`

**Signature:** `value |> expression`

Applies the expression on the right to the value produced on the left. In the right-hand expression, `_` denotes that value, evaluated once. `|>` has the lowest precedence and is left-associative; `_` is valid only on the right side of a pipeline.

*Examples*
- `x |> _ + 1 |> _ * 2`
- `[1,2,3] |> _[0]`
- `sin(time) |> if(_ > 0, 2*_, -_)`

## Available variables

### `$0`

**Signature:** `$0, $1, ...`

In array(...), zero-based index of the first dimension ($0), second ($1), and so on.

---

### `dt`

**Signature:** `dt`

Execution time step.

---

### `e`

**Signature:** `e`

Euler's constant, the base of natural logarithms. It is approximately `2.718281828`.

*Examples*
- `log(e) -> 1`

---

### `pi`

**Signature:** `pi`

The constant pi, the ratio of a circle's circumference to its diameter. It is approximately `3.141592654`.

*Examples*
- `sin(pi/2) -> 1`

---

### `t0`

**Signature:** `t0`

Execution start time.

---

### `t1`

**Signature:** `t1`

Execution end time.

---

### `this`

**Signature:** `this`

'this' is the current full value of the state variable. In scalar mode it is a single value; in vector mode it is the whole vector.

---

### `time`

**Signature:** `time`

Current execution time.

## General functions

### `getModelProperty`

**Signature:** `getModelProperty(name, fallback)`

A custom model property.

*Examples*
- `getModelProperty("title", "untitled")`

---

### `getProperty`

**Signature:** `getProperty(name, fallback)`

A custom property from the current variable.

*Examples*
- `getProperty("unit", "")`

---

### `if`

**Signature:** `if(condition, value[, condition, value, ...], defaultValue)`

Value associated with the first true condition, evaluated in order, or defaultValue. Evaluation is lazy and works element by element with vector or matrix conditions.

*Examples*
- `if(x > 0, x, 0)`
- `if(x < 0, -1, x == 0, 0, 1)`

---

### `integral`

**Signature:** `integral(x)`

Integrates x over time. With Euler it is equivalent to this + x * dt; with RK4 it automatically uses fourth-order Runge-Kutta on integral(...) calls present in state transitions.

*Examples*
- `integral(flow)`

---

### `map`

**Signature:** `map(expr, array)`

Element-by-element transformation of a vector or matrix. Inside expr, $value is the current value and $0, $1, ... are local indices.

*Examples*
- `map($value*2, [1,2,3])`
- `map($0+$value, [10,20,30])`
- `map($0+$1, [[1,2],[3,4]])`

---

### `range`

**Signature:** `range(stop) | range(start, stop[, step])`

A numeric sequence with exclusive end value.

*Examples*
- `range(4) -> [0,1,2,3]`

---

### `readData`

**Signature:** `readData(path, sheet, row, column) | readData(path, sheet, row1, column1, row2, column2)`

Reads values from an XLSX file relative to the model folder. With four arguments it returns a cell; with six arguments it reads an inclusive range, returning a scalar, vector, or matrix. Rows and columns start at 1 and can be expressions that evaluate to positive integers.

*Examples*
- `readData("data/values.xlsx", "Data", time+1, 3)`
`readData("data/values.xlsx", "Data", 2, 1, 10, 4)`

---

### `reduce`

**Signature:** `reduce(op|fn, vector[, init]) | reduce(op|fn, matrix, axis[, init])`

Progressive reduction of a vector or matrix using an operator or a built-in or local function of two arguments (accumulator and element). For matrices axis=0 reduces columns, axis=1 reduces rows.

*Examples*
- `reduce(+, [1,2,3])`
- `reduce(max, [3,7,2])`
- `reduce(+, [[1,2],[3,4]], 0)`

---

### `setModelProperty`

**Signature:** `setModelProperty(name, value)`

Assignment of a custom model property, returning the assigned value.

*Examples*
- `setModelProperty("title", "Experiment")`

---

### `setProperty`

**Signature:** `setProperty(name, value)`

Assignment of a custom property on the current variable, returning the assigned value.

*Examples*
- `setProperty("unit", "kg")`

## Array functions

### `append`

**Signature:** `append(value1, value2[, value3, ...]) | append(vector|matrix, ..., axis)`

Concatenates two or more values in sequence. On vectors it appends elements or vectors. If a matrix is present, axis=0 (default) concatenates rows and axis=1 columns; matrices must have equal size on the other axis. Argument order determines whether they are placed before or after the matrix. Agent matrices support axis=0 only.

*Examples*
- `append([1,2], 3, [4,5])`
- `append([[1,2]], [3,4], [5,6])`
- `append([[1,2],[3,4]], [[5,6],[7,8]])`
- `append([[1,2],[3,4]], [[5,6],[7,8]], 1)`

---

### `appendRow`

**Signature:** `appendRow(matrix, row|value)`

A copy of the matrix with a new row appended at the end. The second argument can be a row vector or a scalar repeated in every column. For agent matrices it adds a new agent.

*Examples*
- `appendRow([[1,2]], [3,4])`
- `appendRow([[1,2]], 0)`
- `appendRow(agents, [3,1])`

---

### `argmax`

**Signature:** `argmax(vector|matrix)`

The index of the first maximum value. For a vector it returns an index; for a matrix it returns [row, column]. In a tie it selects the first element in row and column order.

*Examples*
- `argmax([2,7,4]) -> 1`

---

### `argmin`

**Signature:** `argmin(vector|matrix)`

The index of the first minimum value. For a vector it returns an index; for a matrix it returns [row, column]. In a tie it selects the first element in row and column order.

*Examples*
- `argmin([2,-1,4]) -> 1`

---

### `array`

**Signature:** `array(n0[, n1, ...], expr) | array(columnNames, rows, cols, expr)`

Builds an array by evaluating expr for every combination of dimensions. Each dimension n must be a non-negative integer; $0, $1, ... are the current zero-based indices. The form array(columnNames, rows, cols, expr) creates a matrix with named columns, also accessible as matrix["name"].

*Examples*
- `array(3, $0*2)`
- `array(5, ($0-2)^2)`
- `array(["quantity","price"], 5, 2, 0)`

---

### `col`

**Signature:** `col(matrix, j)`

Column j from the matrix as a vector. j can also be the name of a named column.

*Examples*
- `col([[1,2],[3,4]], 1) -> [2,4]`
- `col(agents, ENERGY)`

---

### `coords`

**Signature:** `coords(matrix[, value])`

The [row, column] coordinates of non-zero cells in a matrix, or only of the cells equal to value if provided.

*Examples*
- `coords([[0,1,0],[2,0,3]]) -> [[0,1],[1,0],[1,2]]`
- `coords([[0,1,0],[2,0,3]], 2) -> [[1,0]]`

---

### `filter`

**Signature:** `filter(cond, array[, mode])`

Selection from a vector or matrix. With omitted mode or 'elements' it keeps the elements for which the condition is true. With mode='rows' it filters matrix rows, where $value is the current row and $0 its index. With mode='cols' it filters matrix columns, where $value is the current column and $0 its index.

*Examples*
- `filter($value>0, [-2,0,3])`
- `filter($0===$1, [[1,2],[3,4]])`
- `filter(grid[$value]==1, coordinates, 'rows')`

---

### `flatten`

**Signature:** `flatten(matrix)`

Turns a matrix into a vector by concatenating its rows.

*Examples*
- `flatten([[1,2],[3,4]]) -> [1,2,3,4]`

---

### `frequency`

**Signature:** `frequency(vector[, n|bins, mode])`

A two-column `[center, frequency]` matrix computed from a numeric vector. Without further arguments it uses distinct values as categories, in increasing order. With integer `n`, it builds n uniform bins from the minimum to the maximum. With `mode='categories'`, the vector supplies categories; with `mode='edges'`, it supplies increasing interval boundaries, left-closed and right-open except for the last interval.

*Examples*
- `frequency([1,2,2,3])`
- `frequency([1,2,2,3], 2)`
- `frequency([0,10,10,20], [0,10,20], "categories")`
- `frequency([0.2,0.8,1.1], [0,1,2], "edges")`

---

### `grid`

**Signature:** `grid(rows, cols[, [nRows, nCols][, collisions[, value]]])`

A spatial matrix from non-negative integer coordinates. rows gives the rows, cols gives the columns. If you provide [nRows, nCols], the resulting matrix has fixed size and raises an error if any coordinate falls outside the bounds. collisions can be 'error', 'first', or 'sum': the first raises an error on coincident coordinates, the second keeps the first occurrence value, the third sums coincident values. If value is omitted it uses 1; if it is scalar it uses that value in every occupied cell; if it is a vector it uses value[i] in the cell at row rows[i] and column cols[i].

*Examples*
- `grid([1,1], [0,2]) -> [[0,0,0],[1,0,1]]`
- `grid([1,1], [0,2], [4,5])`
- `grid([1,1], [0,0], 'sum') -> [[0],[2]]`
- `grid([1,1], [0,2], [4,5], 'error', [1,2])`

---

### `indicesWhere`

**Signature:** `indicesWhere(array) | indicesWhere(cond, array)`

Indices of truthy elements or of elements matching the condition. For a vector it returns a vector of indices; for a matrix it returns a vector of [row,col] pairs.

*Examples*
- `indicesWhere([0,1,0,1]) -> [1,3]`
- `indicesWhere($value>0, [-2,0,3]) -> [2]`
- `indicesWhere($0===$1, [[1,2],[3,4]]) -> [[0,0],[1,1]]`

---

### `intersection`

**Signature:** `intersection(vectorA, vectorB)`

The elements present in both vectors, without duplicates and preserving the order of the first vector.

*Examples*
- `intersection([1,2,2,3], [2,3,4]) -> [2,3]`

---

### `ncols`

**Signature:** `ncols(matrix)`

The number of matrix columns. For an agent population it matches the number of properties.

*Examples*
- `ncols([[1,2],[3,4]]) -> 2`
- `ncols(agents)`

---

### `neighbors`

**Signature:** `neighbors(matrix, row, col[, diagonals[, toroidal]])`

The values of cells neighboring the selected one. With diagonals=true it uses the Moore neighborhood, with diagonals=false only up, down, left, and right. With toroidal=true space wraps around the borders.

*Examples*
- `neighbors([[1,2,3],[4,5,6],[7,8,9]], 1, 1) -> [1,2,3,4,6,7,8,9]`
- `neighbors([[1,2,3],[4,5,6],[7,8,9]], 1, 1, false) -> [2,4,6,8]`
- `neighbors([[1,2,3],[4,5,6],[7,8,9]], 0, 0, false, true) -> [2,4,3,7]`

---

### `nrows`

**Signature:** `nrows(matrix)`

The number of matrix rows. For an agent population it matches the number of agents.

*Examples*
- `nrows([[1,2],[3,4]]) -> 2`
- `nrows(agents)`

---

### `remove`

**Signature:** `remove(array, n) | remove(n, array)`

A copy of a vector without its last n elements, or without its first n elements when n is the first argument. For a matrix it removes rows. n must be a non-negative integer; if it exceeds the size, the result is an empty array.

*Examples*
- `remove([1,2,3,4], 2) -> [1,2]`
- `remove(2, [1,2,3,4]) -> [3,4]`
- `remove([[1,2],[3,4],[5,6]], 1) -> [[1,2],[3,4]]`

---

### `removeAt`

**Signature:** `removeAt(vector, index) | removeAt(matrix, index[, axis])`

A copy without the selected vector element or without the selected matrix row or column. For matrices axis=0 removes a row, axis=1 a column.

*Examples*
- `removeAt([1,2,3], 1) -> [1,3]`
- `removeAt([[1,2],[3,4]], 0) -> [[3,4]]`
- `removeAt([[1,2],[3,4]], 1, 1) -> [[1],[3]]`

---

### `removeRow`

**Signature:** `removeRow(matrix, i)`

A copy of the matrix without row i. For agent matrices it removes agent i.

*Examples*
- `removeRow([[1,2],[3,4]], 0) -> [[3,4]]`
- `removeRow(agents, 2)`

---

### `resize`

**Signature:** `resize(vector, length) | resize(matrix, rows, cols)`

A copy of a vector or matrix with different dimensions. It keeps existing positions, drops excess values, and fills new positions with zeros. Agent matrices are not supported.

*Examples*
- `resize([1,2], 4) -> [1,2,0,0]`
- `resize([[1,2],[3,4]], 3, 4) -> [[1,2,0,0],[3,4,0,0],[0,0,0,0]]`

---

### `row`

**Signature:** `row(matrix, i)`

Row i from the matrix. If the matrix represents agents, it returns the property vector of agent i.

*Examples*
- `row([[1,2],[3,4]], 0) -> [1,2]`
- `row(agents, 0)`

---

### `set`

**Signature:** `set(vector)`

Vector without duplicates, preserving first appearance order.

*Examples*
- `set([3,1,3,2,1]) -> [3,1,2]`

---

### `setAt`

**Signature:** `setAt(vector, index, value) | setAt(matrix, [row,col], value) | setAt(matrix, row, rowVector)`

A copy with the element or row replaced.

*Examples*
- `setAt([1,2,3], 1, 9) -> [1,9,3]`
- `setAt([[1,2],[3,4]], [1,0], 8) -> [[1,2],[8,4]]`

---

### `setCol`

**Signature:** `setCol(matrix, j, vector|value)`

A copy of the matrix with column j replaced by a vector or by a scalar repeated in every row. j can also be the name of a named column.

*Examples*
- `setCol([[1,2],[3,4]], 1, [8,9])`
- `setCol([[1,2],[3,4]], 0, 7)`
- `setCol(agents, ENERGY, newEnergy)`

---

### `setRow`

**Signature:** `setRow(matrix, i, row|value)`

A copy of the matrix with row i replaced by a vector or by a scalar repeated in every column.

*Examples*
- `setRow([[1,2],[3,4]], 1, [8,9])`
- `setRow([[1,2],[3,4]], 0, 7)`
- `setRow(agents, 3, [10,1,4,7])`

---

### `shuffle`

**Signature:** `shuffle(vector|matrix)`

A copy of the vector with its elements randomly shuffled or a copy of the matrix with its rows randomly shuffled.

*Examples*
- `shuffle([1,2,3,4])`
- `shuffle([[1,2],[3,4],[5,6]])`

---

### `size`

**Signature:** `size(array[, axis])`

The size of a vector or matrix. For a vector it returns the length; for a matrix it returns [rows, columns]. With axis=0 or axis=1 it returns a single dimension.

*Examples*
- `size([1,2,3]) -> 3`
- `size([[1,2],[3,4]]) -> [2,2]`
- `size([[1,2],[3,4]], 1) -> 2`

---

### `sort`

**Signature:** `sort(vector)`

A copy of the vector sorted in ascending order.

*Examples*
- `sort([3,1,2]) -> [1,2,3]`

---

### `sum`

**Signature:** `sum(array[, axis])`

Sum of the elements of a vector or matrix. For a matrix without axis it returns the overall sum; with axis=0 it returns column sums, with axis=1 row sums.

*Examples*
- `sum([1,2,3]) -> 6`
- `sum([[1,2],[3,4]]) -> 10`
- `sum([[1,2],[3,4]], 0) -> [4,6]`

---

### `transpose`

**Signature:** `transpose(vector|matrix)`

Swaps the rows and columns of a matrix. A vector becomes a column matrix. Agent matrices are not supported.

*Examples*
- `transpose([1,2,3]) -> [[1],[2],[3]]`
- `transpose([[1,2,3],[4,5,6]]) -> [[1,4],[2,5],[3,6]]`

---

### `union`

**Signature:** `union(vectorA, vectorB)`

Union of two vectors, without duplicates and preserving first appearance order.

*Examples*
- `union([1,2], [2,3]) -> [1,2,3]`

## Machine Learning

### `kMeansFit`

**Signature:** `kMeansFit(X, options)`

Learns an immutable k-means estimator that clusters the rows of matrix X. options requires `k` (cluster count); it may also contain `init` (`"kmeans++"` or `"random"`), `maxIterations`, `tolerance`, `standardize`, and `seed`. Use `seed` for repeatable results and `standardize: true` for features with very different scales. JavaScript engine only.

*Examples*
- `kMeansFit(X, {k: 3, seed: 42})`

---

### `kMeansInfo`

**Signature:** `kMeansInfo(estimator)`

Returns k-means estimator information, including input, options, and diagnostics.

*Examples*
- `kMeansInfo(estimator).diagnostics.inertia`

---

### `kMeansParams`

**Signature:** `kMeansParams(estimator)`

Returns k-means learned parameters: `{centers: matrix}`.

*Examples*
- `kMeansParams(estimator).centers`

---

### `kMeansPredict`

**Signature:** `kMeansPredict(estimator, X)`

Assigns each row of X the cluster index from a k-means estimator. X must have the same feature count and order used for training.

*Examples*
- `kMeansPredict(estimator, [[1,2]])`

---

### `logisticFit`

**Signature:** `logisticFit(X, y[, options])`

Learns an immutable binary logistic classifier from the rows of matrix X and a 0/1 vector y. options may contain `standardize` (default true), `maxIterations` (100), `tolerance` (1e-8), `l2` (0), and `threshold` (0.5). `l2` regularizes coefficients but not the intercept; increase it if the design matrix is singular. JavaScript engine only.

*Examples*
- `logisticFit(X, y, {l2: 0.1})`

---

### `logisticInfo`

**Signature:** `logisticInfo(estimator)`

Returns logistic-classifier information, including input, options, and diagnostics.

*Examples*
- `logisticInfo(classifier).diagnostics.accuracy`

---

### `logisticParams`

**Signature:** `logisticParams(estimator)`

Returns logistic-regression learned parameters: `{coefficients: vector}`.

*Examples*
- `logisticParams(classifier).coefficients`

---

### `logisticPredict`

**Signature:** `logisticPredict(estimator, X[, mode])`

Classifies rows of X with a logistic estimator. Without mode it returns 0 or 1 using the learned threshold; with `"probability"` it returns class-1 probabilities. X must have the same feature count and order used for training.

*Examples*
- `logisticPredict(classifier, X, "probability")`

## Statistical and probabilistic functions

### `average`

**Signature:** `average(array[, axis])`

Arithmetic mean of a vector or matrix. For a matrix without axis it returns the overall mean; with axis=0 it returns column means, with axis=1 row means.

*Examples*
- `average([1,2,3]) -> 2`
- `average([[1,2],[3,4]]) -> 2.5`
- `average([[1,2],[3,4]], 0) -> [2,3]`

---

### `bernoulli`

**Signature:** `bernoulli([p], x, mode)`

Bernoulli distribution; p defaults to 0.5. If x is omitted it samples 0 or 1. With mode=0 it computes the probability mass, with mode=1 the cdf, with mode=2 the discrete quantile.

*Examples*
- `bernoulli()`
- `bernoulli([0.3], 1, 0)`

---

### `binomial`

**Signature:** `binomial([n, p], x, mode)`

Binomial distribution with n trials and success probability p; n defaults to 1 and p to 0.5. If x is omitted it samples a value. With mode=0 it computes the probability mass, with mode=1 the cdf, with mode=2 the discrete quantile.

*Examples*
- `binomial()`
- `binomial([10,0.2], 3, 0)`

---

### `choice`

**Signature:** `choice(vector|matrix)`

Randomly picks one element from a non-empty vector or one row from a non-empty matrix.

*Examples*
- `choice([10,20,30])`
- `choice([[1,2],[3,4]])`

---

### `correlation`

**Signature:** `correlation(x, y)`

Pearson linear correlation coefficient of two numeric vectors of equal length, with at least two values. Returns a number between -1 and 1; reports an error if either vector is constant.

*Examples*
- `correlation([1,2,3],[2,4,6]) -> 1`

---

### `count`

**Signature:** `count(array[, axis]) | count(cond, array[, axis])`

Counts truthy elements or elements matching the condition, using $value and local indices $0, $1, ... as in filter().

*Examples*
- `count([1,0,1]) -> 2`
- `count($value>0, [-2,0,3]) -> 1`
- `count($value==1, [[1,0],[1,1]], 1) -> [1,2]`

---

### `exponential`

**Signature:** `exponential([params], x, mode)`

Exponential distribution; rate defaults to 1. If x is omitted it samples a value. With mode=0 it computes the pdf, with mode=1 the cdf, with mode=2 the icdf.

*Examples*
- `exponential()`
- `exponential([2])`
- `exponential([2], 1.5, 0)`
- `exponential([2], 0.9, 2)`

---

### `gaussian`

**Signature:** `gaussian([mu, sigma], x, mode)`

Normal distribution; mu defaults to 0 and sigma to 1. If x is omitted it samples a value. With mode=0 it computes the pdf, with mode=1 the cdf, with mode=2 the icdf.

*Examples*
- `gaussian()`
- `gaussian([0,1])`
- `gaussian([0,1], 0, 0)`
- `gaussian([0,1], 0.95, 2)`

---

### `linearRegression`

**Signature:** `linearRegression(x, y)`

Linear least-squares regression with an intercept, equivalent to polynomialRegression(x,y,1). Returns the vector [a0,a1,...,R²,RMSE]: coefficients in ascending power order (a0+a1*x+...), followed by R² and RMSE. RMSE is sqrt(sum((y-yPredicted)^2)/n), in y units, without a degrees-of-freedom correction. Requires at least two numeric pairs and non-constant x values.

*Examples*
- `linearRegression([0,1,2],[1,3,5]) -> approximately [1,2,1,0]`

---

### `median`

**Signature:** `median(array[, axis])`

Median of a non-empty numeric vector or matrix. With an even number of values it returns the mean of the two middle values. For a matrix, omit `axis` to use all values, use `axis=0` for columns or `axis=1` for rows.

*Examples*
- `median([3,1,2]) -> 2`
- `median([1,4]) -> 2.5`

---

### `mode`

**Signature:** `mode(array[, axis])`

Mode of a non-empty numeric vector or matrix. Returns the most frequent value; ties select the smallest value, including when all values are distinct. For a matrix, omit `axis` to use all values, use `axis=0` for columns or `axis=1` for rows.

*Examples*
- `mode([3,1,3,1]) -> 1`

---

### `poisson`

**Signature:** `poisson([rate], x, mode)`

Poisson distribution with rate; rate defaults to 1. If x is omitted it samples a value. With mode=0 it computes the probability mass, with mode=1 the cdf, with mode=2 the discrete quantile.

*Examples*
- `poisson()`
- `poisson([4], 2, 0)`

---

### `polynomialRegression`

**Signature:** `polynomialRegression(x, y[, degree])`

Polynomial least-squares regression with an intercept. `degree` is a non-negative integer, default 1; requires at least degree+1 observations and enough distinct x values. Returns the vector [a0,a1,...,R²,RMSE]: coefficients in ascending power order (a0+a1*x+...), followed by R² and RMSE. RMSE is sqrt(sum((y-yPredicted)^2)/n), in y units, without a degrees-of-freedom correction. Degree 0 estimates the mean. For constant y, R² is 1. Uses QR with scaled data; reports numerically dependent bases or unrepresentable results. For high degrees or strongly shifted x, original-coordinate coefficients may lose precision.

*Examples*
- `polynomialRegression([0,1,2],[1,4,9],2) -> approximately [1,2,1,1,0]`

---

### `rand`

**Signature:** `rand([max]) | rand(min, max)`

Uniform random number. With no arguments it returns a value between 0 and 1; with one argument between 0 and max; with two arguments between min and max.

*Examples*
- `rand()`
- `rand(10)`
- `rand(-1, 1)`

---

### `randInt`

**Signature:** `randInt(max) | randInt(min, max)`

Uniform random integer, with inclusive upper bound. With one argument it returns an integer between 0 and max; with two arguments between min and max.

*Examples*
- `randInt(5)`
- `randInt(2, 7)`

---

### `stdev`

**Signature:** `stdev(array[, axis])`

Standard deviation of a vector or matrix. For a matrix without axis it returns the overall standard deviation; with axis=0 it returns column standard deviations, with axis=1 row standard deviations.

*Examples*
- `stdev([1,2,3])`

---

### `uniform`

**Signature:** `uniform([min, max], x, mode)`

Uniform distribution; min defaults to 0 and max to 1. If x is omitted it samples a value. With mode=0 it computes the pdf, with mode=1 the cdf, with mode=2 the icdf.

*Examples*
- `uniform()`
- `uniform([0,10], 3, 1)`
- `uniform([0,10], 0.25, 2)`

## Math functions

### `%`

**Signature:** `a % b`

Euclidean remainder of `a` divided by `b`. With a positive divisor, the result is between `0` and `b-1`, even when `a` is negative. It operates element by element on vectors and matrices.

*Examples*
- `7 % 3 -> 1`
- `-1 % 3 -> 2`
- `[1,2,3] % 2 -> [1,0,1]`

---

### `abs`

**Signature:** `abs(x)`

Absolute value.

*Examples*
- `abs(-3) -> 3`

---

### `acos`

**Signature:** `acos(x)`

Arc cosine.

*Examples*
- `acos(1) -> 0`

---

### `and`

**Signature:** `a and b`

Boolean operator equivalent to &&.

*Examples*
- `a and b`

---

### `asin`

**Signature:** `asin(x)`

Arc sine.

*Examples*
- `asin(0) -> 0`

---

### `atan`

**Signature:** `atan(x)`

Arc tangent.

*Examples*
- `atan(0) -> 0`

---

### `atan2`

**Signature:** `atan2(y, x)`

Two-argument arc tangent (y, x).

*Examples*
- `atan2(0, 1) -> 0`

---

### `ceil`

**Signature:** `ceil(x)`

Round up.

*Examples*
- `ceil(1.2) -> 2`

---

### `cos`

**Signature:** `cos(x)`

Trigonometric cosine.

*Examples*
- `cos(0) -> 1`

---

### `cosh`

**Signature:** `cosh(x)`

Hyperbolic cosine.

*Examples*
- `cosh(0) -> 1`

---

### `exp`

**Signature:** `exp(x)`

Natural exponential e^x.

*Examples*
- `exp(0) -> 1`

---

### `floor`

**Signature:** `floor(x)`

Round down.

*Examples*
- `floor(1.8) -> 1`

---

### `int`

**Signature:** `int(x)`

Remove the fractional part.

*Examples*
- `int(-1.8) -> -1`

---

### `log`

**Signature:** `log(x[, base])`

Logarithm of x. Without base it computes the natural logarithm; with base it computes log(x)/log(base). x and base can be scalars or arrays with compatible shapes.

*Examples*
- `log(1) -> 0`
- `log(8, 2) -> 3`
- `log([1,10,100], 10) -> [0,1,2]`

---

### `max`

**Signature:** `max(x1, x2, ...)`

Maximum of the provided values.

*Examples*
- `max(2, 7, 4) -> 7`

---

### `min`

**Signature:** `min(x1, x2, ...)`

Minimum of the provided values.

*Examples*
- `min(2, 7, 4) -> 2`

---

### `not`

**Signature:** `not x`

Boolean operator equivalent to !.

*Examples*
- `not x`

---

### `or`

**Signature:** `a or b`

Boolean operator equivalent to ||.

*Examples*
- `a or b`

---

### `piecewise`

**Signature:** `piecewise(cx, cy, x)`

Signal defined by control points with linear interpolation. cx and cy are numeric vectors of the same length, with at least two items; cx must be strictly increasing. x can be a scalar, vector, or matrix. Outside the cx interval it returns the nearest endpoint value.

*Examples*
- `piecewise([0,2,5], [0,10,4], time)`

---

### `pos`

**Signature:** `pos(x)`

Positive part of x: x if positive, otherwise 0. It also operates element by element on vectors and matrices.

*Examples*
- `pos(-2) -> 0`

---

### `pow`

**Signature:** `pow(base, exp)`

Power: base raised to exponent.

*Examples*
- `pow(2, 3) -> 8`

---

### `round`

**Signature:** `round(x)`

Round to the nearest integer.

*Examples*
- `round(1.6) -> 2`

---

### `sign`

**Signature:** `sign(x)`

Sign of the number: -1, 0, or 1.

*Examples*
- `sign(-4) -> -1`

---

### `sin`

**Signature:** `sin(x)`

Trigonometric sine.

*Examples*
- `sin(0) -> 0`

---

### `sinh`

**Signature:** `sinh(x)`

Hyperbolic sine.

*Examples*
- `sinh(0) -> 0`

---

### `spline`

**Signature:** `spline(cx, cy, x)`

Signal defined by control points with a natural cubic spline. cx and cy are numeric vectors of the same length, with at least two items; cx must be strictly increasing. x can be a scalar, vector, or matrix. Outside the cx interval it returns the nearest endpoint value.

*Examples*
- `spline([0,2,5], [0,10,4], time)`

---

### `sqrt`

**Signature:** `sqrt(x)`

Square root.

*Examples*
- `sqrt(9) -> 3`

---

### `tan`

**Signature:** `tan(x)`

Trigonometric tangent.

*Examples*
- `tan(0) -> 0`

---

### `tanh`

**Signature:** `tanh(x)`

Hyperbolic tangent.

*Examples*
- `tanh(0) -> 0`

---

### `trunc`

**Signature:** `trunc(x)`

Remove the fractional part.

*Examples*
- `trunc(-1.8) -> -1`

## Agent functions and variables

### `$i`

**Signature:** `$i`

Row index of the current agent or cell. In scalar execution it is 0; in vector execution it identifies the local component; in matrix agent-based contexts it is the current row.

---

### `$j`

**Signature:** `$j`

Column index of the current agent or cell in matrix agent-based contexts. It is not available for non-matrix structures.

---

### `agentIndicesWhere`

**Signature:** `agentIndicesWhere(cond, agents)`

The indices of agents for which the condition is true. Inside the condition self is the current agent row and $i its index.

*Examples*
- `agentIndicesWhere(self[STATE] == 1, agents)`

---

### `agents`

**Signature:** `agents(fieldNames[, rowsOrCount])`

Creates an agent matrix with a property schema. fieldNames is a vector of field names; the second argument can be an optional matrix of initial agents or a number of agents to initialize with zeros.

*Examples*
- `agents(["ID","STATE","X","Y"])`
- `agents(["ID","STATE"], [[1,0],[2,1]])`
- `agents(["X","Y","VX","VY"], 10)`

---

### `agentSpace`

**Signature:** `agentSpace(agents, xCol, yCol[, idCol][, [rows, cols][, neighborhood[, toroidal[, radius]]]])`

A spatial index for an agent population with non-negative integer coordinates in columns xCol and yCol. If you provide idCol, space cells store that property values instead of row indices. neighborhood can be 'moore' or 'vonNeumann'.

*Examples*
- `agentSpace(agents, X, Y)`

---

### `allNeighborCounts`

**Signature:** `allNeighborCounts(agents, space)`

A vector with the neighbor count of every agent.

*Examples*
- `allNeighborCounts(agents, space)`

---

### `filterAgents`

**Signature:** `filterAgents(cond, agents)`

The sub-population of agents satisfying the condition. Inside the condition self is the current agent row and $i its index.

*Examples*
- `filterAgents(self[ENERGY] > 0, agents)`

---

### `mapAgents`

**Signature:** `mapAgents(expr, agents)`

Row-by-row transformation of all agents. expr must return a new row with the same length for each agent. Inside expr self is the current agent row and $i its index.

*Examples*
- `mapAgents(setAt(self, ENERGY, self[ENERGY] + 1), agents)`

---

### `neighborCountOf`

**Signature:** `neighborCountOf(agents, space, i)`

How many neighbors agent i has in the given space.

*Examples*
- `neighborCountOf(agents, space, 0)`

---

### `neighborsOf`

**Signature:** `neighborsOf(agents, space, i)`

The references of agents neighboring the agent at row i, using the space built with agentSpace(...). If agentSpace uses idCol, the returned references are those identifier values; otherwise they are row indices. It excludes the agent itself.

*Examples*
- `neighborsOf(agents, space, 0)`

---

### `self`

**Signature:** `self`

Current local variable value. In scalar execution it matches the variable value; in vector execution it refers to the current agent component; in matrix agent-based contexts it matches the current cell value.

---

### `spaceMatrix`

**Signature:** `spaceMatrix(space)`

The matrix of agent counts per cell from an agentSpace(...) value. Useful when you want to treat space as a generic matrix.

*Examples*
- `spaceMatrix(agentSpace(agents, X, Y))`
