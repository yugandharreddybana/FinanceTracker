package com.financetracker.repository;

import com.financetracker.model.VaultSecret;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface VaultSecretRepository extends JpaRepository<VaultSecret, String> {
    List<VaultSecret> findByUserIdOrderByCreatedAtDesc(String userId);
    Optional<VaultSecret> findByIdAndUserId(String id, String userId);
}
