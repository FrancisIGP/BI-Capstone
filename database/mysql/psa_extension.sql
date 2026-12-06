-- MySQL 8.4 extension for GDPeso: serving tables for the PSA and World Bank workbook datasets.
-- Connect to database `2026_3dsa_4_GDPeso` before running this file.
-- Additive only: creates two new tables, touches none of the original 26, inserts no data.
-- Requires InnoDB for the foreign key. Run once, after database/mysql/schema.sql.
--
-- dim_psa_dataset       one row per published table (for example GRDP-1.2 or Summary-2.2)
-- fact_psa_observation  one row per (item, period) value, in the order of the source workbook
CREATE TABLE dim_psa_dataset (
    dataset_key INTEGER,
    data_group VARCHAR(32) NOT NULL,
    dataset_id VARCHAR(64) NOT NULL,
    display_order INTEGER NOT NULL,
    title LONGTEXT,
    unit_name LONGTEXT,
    source_name LONGTEXT,
    sheet_name VARCHAR(64),
    PRIMARY KEY (dataset_key),
    UNIQUE KEY uq_psa_dataset (data_group, dataset_id)
);

CREATE TABLE fact_psa_observation (
    dataset_key INTEGER NOT NULL,
    observation_no INTEGER NOT NULL,
    item_name VARCHAR(255) NOT NULL,
    period_label VARCHAR(32) NOT NULL,
    value DECIMAL(24,6) NOT NULL,
    PRIMARY KEY (dataset_key, observation_no),
    FOREIGN KEY (dataset_key) REFERENCES dim_psa_dataset (dataset_key)
);

-- Operator step (replace the account name with the read-only API account):
-- GRANT SELECT ON `2026_3dsa_4_GDPeso`.dim_psa_dataset TO '<api-account>'@'%';
-- GRANT SELECT ON `2026_3dsa_4_GDPeso`.fact_psa_observation TO '<api-account>'@'%';
