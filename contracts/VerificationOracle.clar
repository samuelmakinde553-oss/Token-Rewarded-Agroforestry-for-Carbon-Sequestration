(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-PROJECT-ID u101)
(define-constant ERR-INVALID-SEQUESTRATION-AMOUNT u102)
(define-constant ERR-INVALID-TIMESTAMP u103)
(define-constant ERR-INVALID-ORACLE u104)
(define-constant ERR-VERIFICATION-ALREADY-EXISTS u105)
(define-constant ERR-VERIFICATION-NOT-FOUND u106)
(define-constant ERR-INVALID-SIGNATURE u107)
(define-constant ERR-INVALID-DATA-HASH u108)
(define-constant ERR-ORACLE-NOT-REGISTERED u109)
(define-constant ERR-MAX-ORACLES-EXCEEDED u110)
(define-constant ERR-INVALID-THRESHOLD u111)
(define-constant ERR-INVALID-STATUS u112)
(define-constant ERR-INVALID-LOCATION u113)
(define-constant ERR-INVALID-METRIC u114)
(define-constant ERR-INVALID-PROOF u115)
(define-constant ERR-INSUFFICIENT-QUORUM u116)
(define-constant ERR-ALREADY-VOTED u117)
(define-constant ERR-VOTING_PERIOD_EXPIRED u118)
(define-constant ERR-INVALID-REWARD-CONTRACT u119)
(define-constant ERR-INVALID-NFT-CONTRACT u120)

(define-data-var next-verification-id uint u0)
(define-data-var oracle-threshold uint u3)
(define-data-var max-oracles uint u10)
(define-data-var voting-period uint u144)
(define-data-var reward-contract (optional principal) none)
(define-data-var nft-contract (optional principal) none)

(define-map oracles principal { active: bool, score: uint })
(define-map verifications
  uint
  {
    project-id: uint,
    sequestration-amount: uint,
    timestamp: uint,
    data-hash: (buff 32),
    location: (string-utf8 100),
    metric: (string-utf8 50),
    status: (string-ascii 20),
    submitter: principal
  }
)
(define-map verification-votes uint { votes: uint, quorum-reached: bool })
(define-map oracle-votes { verification-id: uint, oracle: principal } bool)
(define-map verification-proofs uint (buff 256))

(define-read-only (get-verification (id uint))
  (map-get? verifications id)
)

(define-read-only (get-verification-votes (id uint))
  (map-get? verification-votes id)
)

(define-read-only (get-oracle (oracle principal))
  (map-get? oracles oracle)
)

(define-read-only (is-oracle-registered (oracle principal))
  (is-some (map-get? oracles oracle))
)

(define-private (validate-project-id (id uint))
  (if (> id u0)
      (ok true)
      (err ERR-INVALID-PROJECT-ID))
)

(define-private (validate-sequestration-amount (amount uint))
  (if (> amount u0)
      (ok true)
      (err ERR-INVALID-SEQUESTRATION-AMOUNT))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-data-hash (hash (buff 32)))
  (if (is-eq (len hash) u32)
      (ok true)
      (err ERR-INVALID-DATA-HASH))
)

(define-private (validate-location (loc (string-utf8 100)))
  (if (and (> (len loc) u0) (<= (len loc) u100))
      (ok true)
      (err ERR-INVALID-LOCATION))
)

(define-private (validate-metric (met (string-utf8 50)))
  (if (or (is-eq met u"CO2") (is-eq met u"biomass") (is-eq met u"soil-carbon"))
      (ok true)
      (err ERR-INVALID-METRIC))
)

(define-private (validate-proof (proof (buff 256)))
  (if (> (len proof) u0)
      (ok true)
      (err ERR-INVALID-PROOF))
)

(define-private (validate-signature (sig (buff 65) ) (msg (buff 32)))
  (ok true)
)

(define-public (register-oracle (oracle principal))
  (begin
    (asserts! (< (len (map-keys oracles)) (var-get max-oracles)) (err ERR-MAX-ORACLES-EXCEEDED))
    (asserts! (is-none (map-get? oracles oracle)) (err ERR-ORACLE-NOT-REGISTERED))
    (map-set oracles oracle { active: true, score: u0 })
    (ok true)
  )
)

(define-public (set-oracle-threshold (new-threshold uint))
  (begin
    (asserts! (is-eq tx-sender (unwrap! (var-get reward-contract) (err ERR-NOT-AUTHORIZED))) (err ERR-NOT-AUTHORIZED))
    (asserts! (and (> new-threshold u0) (<= new-threshold (var-get max-oracles))) (err ERR-INVALID-THRESHOLD))
    (var-set oracle-threshold new-threshold)
    (ok true)
  )
)

(define-public (set-reward-contract (contract principal))
  (begin
    (asserts! (is-none (var-get reward-contract)) (err ERR-INVALID-REWARD-CONTRACT))
    (var-set reward-contract (some contract))
    (ok true)
  )
)

(define-public (set-nft-contract (contract principal))
  (begin
    (asserts! (is-none (var-get nft-contract)) (err ERR-INVALID-NFT-CONTRACT))
    (var-set nft-contract (some contract))
    (ok true)
  )
)

(define-public (submit-verification
  (project-id uint)
  (sequestration-amount uint)
  (data-hash (buff 32))
  (location (string-utf8 100))
  (metric (string-utf8 50))
  (proof (buff 256))
  (signature (buff 65))
)
  (let ((next-id (var-get next-verification-id)))
    (try! (validate-project-id project-id))
    (try! (validate-sequestration-amount sequestration-amount))
    (try! (validate-data-hash data-hash))
    (try! (validate-location location))
    (try! (validate-metric metric))
    (try! (validate-proof proof))
    (try! (validate-signature signature data-hash))
    (map-set verifications next-id
      {
        project-id: project-id,
        sequestration-amount: sequestration-amount,
        timestamp: block-height,
        data-hash: data-hash,
        location: location,
        metric: metric,
        status: "pending",
        submitter: tx-sender
      }
    )
    (map-set verification-votes next-id { votes: u0, quorum-reached: false })
    (map-set verification-proofs next-id proof)
    (var-set next-verification-id (+ next-id u1))
    (print { event: "verification-submitted", id: next-id })
    (ok next-id)
  )
)

(define-public (vote-on-verification (verification-id uint) (vote bool))
  (let ((oracle-info (unwrap! (map-get? oracles tx-sender) (err ERR-ORACLE-NOT-REGISTERED)))
        (verification (unwrap! (map-get? verifications verification-id) (err ERR-VERIFICATION-NOT-FOUND)))
        (votes (unwrap! (map-get? verification-votes verification-id) (err ERR-VERIFICATION-NOT-FOUND)))
        (voted (map-get? oracle-votes { verification-id: verification-id, oracle: tx-sender })))
    (asserts! (get active oracle-info) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-none voted) (err ERR-ALREADY-VOTED))
    (asserts! (is-eq (get status verification) "pending") (err ERR-INVALID-STATUS))
    (asserts! (<= (+ (get timestamp verification) (var-get voting-period)) block-height) (err ERR-VOTING_PERIOD_EXPIRED))
    (if vote
        (map-set verification-votes verification-id { votes: (+ (get votes votes) u1), quorum-reached: (>= (+ (get votes votes) u1) (var-get oracle-threshold)) })
        (ok true))
    (map-set oracle-votes { verification-id: verification-id, oracle: tx-sender } vote)
    (if (and vote (>= (+ (get votes votes) u1) (var-get oracle-threshold)))
        (begin
          (map-set verifications verification-id (merge verification { status: "approved" }))
          (try! (trigger-rewards verification-id))
        )
        (ok true))
    (print { event: "vote-cast", verification-id: verification-id, vote: vote })
    (ok true)
  )
)

(define-private (trigger-rewards (verification-id uint))
  (let ((verification (unwrap! (map-get? verifications verification-id) (err ERR-VERIFICATION-NOT-FOUND)))
        (reward-principal (unwrap! (var-get reward-contract) (err ERR-INVALID-REWARD-CONTRACT)))
        (nft-principal (unwrap! (var-get nft-contract) (err ERR-INVALID-NFT-CONTRACT))))
    (as-contract (contract-call? reward-principal distribute-rewards (get project-id verification) (get sequestration-amount verification) (get submitter verification)))
    (as-contract (contract-call? nft-principal mint-credit-nft verification-id (get submitter verification)))
    (print { event: "rewards-triggered", verification-id: verification-id })
    (ok true)
  )
)

(define-public (get-verification-count)
  (ok (var-get next-verification-id))
)

(define-public (check-verification-status (id uint))
  (match (map-get? verifications id)
    v (ok (get status v))
    (err ERR-VERIFICATION-NOT-FOUND))
)