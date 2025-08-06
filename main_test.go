package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gorilla/mux"
)

func TestHealthHandler(t *testing.T) {
	req, err := http.NewRequest("GET", "/health", nil)
	if err != nil {
		t.Fatal(err)
	}

	rr := httptest.NewRecorder()
	handler := http.HandlerFunc(healthHandler)

	handler.ServeHTTP(rr, req)

	if status := rr.Code; status != http.StatusOK {
		t.Errorf("handler returned wrong status code: got %v want %v",
			status, http.StatusOK)
	}

	var health Health
	if err := json.Unmarshal(rr.Body.Bytes(), &health); err != nil {
		t.Errorf("could not unmarshal response: %v", err)
	}

	if health.Status != "healthy" {
		t.Errorf("handler returned wrong status: got %v want %v",
			health.Status, "healthy")
	}
}

func TestHomeHandler(t *testing.T) {
	req, err := http.NewRequest("GET", "/", nil)
	if err != nil {
		t.Fatal(err)
	}

	rr := httptest.NewRecorder()
	handler := http.HandlerFunc(homeHandler)

	handler.ServeHTTP(rr, req)

	if status := rr.Code; status != http.StatusOK {
		t.Errorf("handler returned wrong status code: got %v want %v",
			status, http.StatusOK)
	}

	expected := "Welcome to the Go 1.24 REST API!"
	var response map[string]string
	if err := json.Unmarshal(rr.Body.Bytes(), &response); err != nil {
		t.Errorf("could not unmarshal response: %v", err)
	}

	if response["message"] != expected {
		t.Errorf("handler returned unexpected message: got %v want %v",
			response["message"], expected)
	}
}

func TestGetUsersHandler(t *testing.T) {
	req, err := http.NewRequest("GET", "/api/users", nil)
	if err != nil {
		t.Fatal(err)
	}

	rr := httptest.NewRecorder()
	handler := http.HandlerFunc(getUsersHandler)

	handler.ServeHTTP(rr, req)

	if status := rr.Code; status != http.StatusOK {
		t.Errorf("handler returned wrong status code: got %v want %v",
			status, http.StatusOK)
	}

	var responseUsers []User
	if err := json.Unmarshal(rr.Body.Bytes(), &responseUsers); err != nil {
		t.Errorf("could not unmarshal response: %v", err)
	}

	if len(responseUsers) != 2 {
		t.Errorf("handler returned wrong number of users: got %v want %v",
			len(responseUsers), 2)
	}
}

func TestGetUserHandler(t *testing.T) {
	req, err := http.NewRequest("GET", "/api/users/1", nil)
	if err != nil {
		t.Fatal(err)
	}

	rr := httptest.NewRecorder()

	// Create a new router for the test
	router := mux.NewRouter()
	router.HandleFunc("/api/users/{id}", getUserHandler).Methods("GET")

	router.ServeHTTP(rr, req)

	if status := rr.Code; status != http.StatusOK {
		t.Errorf("handler returned wrong status code: got %v want %v",
			status, http.StatusOK)
	}

	var user User
	if err := json.Unmarshal(rr.Body.Bytes(), &user); err != nil {
		t.Errorf("could not unmarshal response: %v", err)
	}

	if user.ID != 1 {
		t.Errorf("handler returned wrong user ID: got %v want %v",
			user.ID, 1)
	}
}

func TestGetUserHandlerNotFound(t *testing.T) {
	req, err := http.NewRequest("GET", "/api/users/999", nil)
	if err != nil {
		t.Fatal(err)
	}

	rr := httptest.NewRecorder()

	// Create a new router for the test
	router := mux.NewRouter()
	router.HandleFunc("/api/users/{id}", getUserHandler).Methods("GET")

	router.ServeHTTP(rr, req)

	if status := rr.Code; status != http.StatusNotFound {
		t.Errorf("handler returned wrong status code: got %v want %v",
			status, http.StatusNotFound)
	}
}